use std::{
    collections::BTreeSet,
    time::{Duration, SystemTime},
};

use anyhow::Context;
use aws_sdk_s3::{
    Client,
    primitives::{ByteStream, DateTime},
    types::ObjectLockMode,
};
use chrono::{Days, NaiveDate};
use sqlx::PgPool;

use crate::chain;

const KEPT_FOR: Duration = Duration::from_secs(10 * 365 * 86_400);

pub struct Store {
    pub client: Client,
    pub bucket: String,
}

pub fn key(day: NaiveDate) -> String {
    format!("seals/{day}.json")
}

pub async fn seal_day(db: &PgPool, store: &Store, day: NaiveDate) -> anyhow::Result<bool> {
    chain::extend_all(db).await?;
    if chain::unchained_before(db, day + Days::new(1)).await? > 0 {
        return Ok(false);
    }
    let last: Option<(i64, Vec<u8>)> = sqlx::query_as(
        "select c.position, c.hash from worker.chain c join audit.entries e on e.position = c.position \
         where e.at < ($1::date + 1)::timestamp at time zone 'UTC' order by c.position desc limit 1",
    )
    .bind(day)
    .fetch_optional(db)
    .await?;
    let Some((position, hash)) = last else {
        return Ok(false);
    };
    let body = serde_json::json!({ "day": day, "position": position, "hash": hex::encode(hash) });
    let result = store
        .client
        .put_object()
        .bucket(&store.bucket)
        .key(key(day))
        .body(ByteStream::from(serde_json::to_vec(&body)?))
        .if_none_match("*")
        .object_lock_mode(ObjectLockMode::Compliance)
        .object_lock_retain_until_date(DateTime::from(SystemTime::now() + KEPT_FOR))
        .send()
        .await;
    match result {
        Ok(_) => Ok(true),
        Err(error)
            if error
                .raw_response()
                .is_some_and(|r| r.status().as_u16() == 412) =>
        {
            Ok(false)
        }
        Err(error) => Err(error).context("the seal was not written"),
    }
}

pub async fn seal_missing(db: &PgPool, store: &Store, until: NaiveDate) -> anyhow::Result<()> {
    let days = list(store).await?.written.into_iter().map(|(day, _)| day);
    let newest = days.filter(|day| *day <= until).max();
    let mut day = newest.map_or(until, |day| day + Days::new(1));
    while day <= until {
        seal_day(db, store, day).await?;
        day = day + Days::new(1);
    }
    Ok(())
}

#[derive(Default)]
struct Listed {
    written: Vec<(NaiveDate, String)>,
    deleted: Vec<NaiveDate>,
}

fn day_of(key: Option<&str>) -> anyhow::Result<NaiveDate> {
    let key = key.context("a seal has no name")?;
    let day = key
        .strip_prefix("seals/")
        .and_then(|name| name.strip_suffix(".json"))
        .and_then(|day| day.parse().ok());
    day.with_context(|| format!("{key} is not a seal"))
}

async fn list(store: &Store) -> anyhow::Result<Listed> {
    let mut listed = Listed::default();
    let (mut key, mut version) = (None, None);
    loop {
        let request = store.client.list_object_versions().bucket(&store.bucket);
        let page = request
            .prefix("seals/")
            .set_key_marker(key)
            .set_version_id_marker(version)
            .send()
            .await
            .context("the seals could not be listed")?;
        for found in page.versions() {
            let id = found.version_id().context("a seal has no version")?;
            listed.written.push((day_of(found.key())?, id.to_owned()));
        }
        for mark in page.delete_markers() {
            listed.deleted.push(day_of(mark.key())?);
        }
        if !page.is_truncated().unwrap_or(false) {
            return Ok(listed);
        }
        key = page.next_key_marker().map(str::to_owned);
        version = page.next_version_id_marker().map(str::to_owned);
        anyhow::ensure!(key.is_some(), "the list of seals was cut short");
    }
}

pub async fn check_seals(db: &PgPool, store: &Store) -> anyhow::Result<usize> {
    let listed = list(store).await?;
    if let Some(day) = listed.deleted.first() {
        anyhow::bail!("the seal of {day} was deleted");
    }
    let mut days = BTreeSet::new();
    for (day, _) in &listed.written {
        anyhow::ensure!(days.insert(*day), "the seal of {day} was written over");
    }
    for (day, version) in &listed.written {
        check_seal(db, store, *day, version).await?;
    }
    let due = chrono::Utc::now().date_naive() - Days::new(2);
    let Some(mut day) = days.first().copied() else {
        let waiting = chain::starts_by(db, due).await?;
        anyhow::ensure!(!waiting, "no day is sealed");
        return Ok(0);
    };
    while day <= due {
        anyhow::ensure!(days.contains(&day), "{day} has no seal");
        day = day + Days::new(1);
    }
    Ok(days.len())
}

async fn check_seal(
    db: &PgPool,
    store: &Store,
    day: NaiveDate,
    version: &str,
) -> anyhow::Result<()> {
    let request = store.client.get_object().bucket(&store.bucket);
    let found = request
        .key(key(day))
        .version_id(version)
        .send()
        .await
        .with_context(|| format!("the seal of {day} could not be read"))?;
    let locked = found.object_lock_mode() == Some(&ObjectLockMode::Compliance);
    anyhow::ensure!(locked, "the seal of {day} is not locked");
    let seal: serde_json::Value = serde_json::from_slice(&found.body.collect().await?.into_bytes())?;
    let position = seal["position"]
        .as_i64()
        .context("a seal has no position")?;
    let sealed = seal["hash"].as_str().context("a seal has no hash")?;
    let held = chain::hash_at(db, position).await?;
    anyhow::ensure!(
        seal["day"] == day.to_string() && held.is_some_and(|hash| hex::encode(hash) == sealed),
        "the seal of {day} does not match the history"
    );
    Ok(())
}

impl Store {
    pub fn from_env() -> anyhow::Result<Option<Store>> {
        let var = |name: &str| std::env::var(name).ok().filter(|value| !value.is_empty());
        let Some(bucket) = var("SEAL_BUCKET") else {
            return Ok(None);
        };
        let credentials = aws_sdk_s3::config::Credentials::new(
            var("SEAL_ACCESS_KEY").context("SEAL_ACCESS_KEY is not set")?,
            var("SEAL_SECRET_KEY").context("SEAL_SECRET_KEY is not set")?,
            None,
            None,
            "env",
        );
        let mut config = aws_sdk_s3::Config::builder()
            .behavior_version_latest()
            .region(aws_sdk_s3::config::Region::new(
                var("SEAL_REGION").unwrap_or_else(|| "us-east-1".into()),
            ))
            .credentials_provider(credentials)
            .force_path_style(true);
        if let Some(endpoint) = var("SEAL_ENDPOINT") {
            config = config.endpoint_url(endpoint);
        }
        Ok(Some(Store {
            client: Client::from_conf(config.build()),
            bucket,
        }))
    }
}
