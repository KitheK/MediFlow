use std::time::{Duration, SystemTime};

use anyhow::Context;
use aws_sdk_s3::{
    Client,
    primitives::{ByteStream, DateTime},
    types::ObjectLockMode,
};
use chrono::NaiveDate;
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
    if chain::unchained_before(db, day + chrono::Days::new(1)).await? > 0 {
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

pub async fn check_seals(db: &PgPool, store: &Store) -> anyhow::Result<usize> {
    let mut names = Vec::new();
    let mut pages = store
        .client
        .list_objects_v2()
        .bucket(&store.bucket)
        .prefix("seals/")
        .into_paginator()
        .send();
    while let Some(page) = pages.next().await {
        let page = page.context("the seals could not be listed")?;
        for object in page.contents() {
            names.push(object.key().context("a seal has no name")?.to_owned());
        }
    }
    let mut checked = 0;
    for name in &names {
        let bytes = store
            .client
            .get_object()
            .bucket(&store.bucket)
            .key(name)
            .send()
            .await
            .with_context(|| format!("{name} could not be read"))?
            .body
            .collect()
            .await?
            .into_bytes();
        let seal: serde_json::Value = serde_json::from_slice(&bytes)?;
        let position = seal["position"]
            .as_i64()
            .context("a seal has no position")?;
        let sealed = seal["hash"].as_str().context("a seal has no hash")?;
        let held = chain::hash_at(db, position).await?;
        anyhow::ensure!(
            held.is_some_and(|hash| hex::encode(hash) == sealed),
            "{name} does not match the history"
        );
        checked += 1;
    }
    Ok(checked)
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
