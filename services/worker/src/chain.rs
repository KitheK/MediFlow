use anyhow::Context;
use sha2::{Digest, Sha256};
use sqlx::PgPool;

const LOCK: i64 = 7302;

macro_rules! old {
    () => {
        "e.at < now() - interval '1 minute' \
         and e.xmin::text::bigint < (pg_snapshot_xmin(pg_current_snapshot())::text::bigint & 4294967295)"
    };
}

macro_rules! unchained {
    () => {
        "select count(*) from audit.entries e \
         where e.position > coalesce((select max(position) from worker.chain), 0)"
    };
}

pub fn link(before: &[u8], entry: &str) -> Vec<u8> {
    let mut hasher = Sha256::new();
    hasher.update(before);
    hasher.update(entry.as_bytes());
    hasher.finalize().to_vec()
}

pub async fn extend(db: &PgPool, batch: i64) -> anyhow::Result<usize> {
    step(db, batch, false).await
}

pub async fn extend_all(db: &PgPool) -> anyhow::Result<usize> {
    let mut total = 0;
    loop {
        let added = step(db, 1000, true).await?;
        if added == 0 {
            return Ok(total);
        }
        total += added;
    }
}

async fn step(db: &PgPool, batch: i64, wait: bool) -> anyhow::Result<usize> {
    let mut tx = db.begin().await?;
    if wait {
        sqlx::query("select pg_advisory_xact_lock($1)")
            .bind(LOCK)
            .execute(&mut *tx)
            .await?;
    } else {
        let locked: bool = sqlx::query_scalar("select pg_try_advisory_xact_lock($1)")
            .bind(LOCK)
            .fetch_one(&mut *tx)
            .await?;
        if !locked {
            return Ok(0);
        }
    }
    let (last, mut hash): (i64, Vec<u8>) =
        sqlx::query_as("select position, hash from worker.chain order by position desc limit 1")
            .fetch_optional(&mut *tx)
            .await?
            .unwrap_or((0, vec![0; 32]));
    let rows: Vec<(i64, String, bool)> = sqlx::query_as(concat!(
        "select e.position, to_jsonb(e)::text, ",
        old!(),
        " from audit.entries e where e.position > $1 order by e.position limit $2"
    ))
    .bind(last)
    .bind(batch)
    .fetch_all(&mut *tx)
    .await?;
    let mut added = 0;
    for (position, text, old_enough) in rows {
        if !old_enough {
            break;
        }
        hash = link(&hash, &text);
        sqlx::query("insert into worker.chain (position, hash) values ($1, $2)")
            .bind(position)
            .bind(&hash)
            .execute(&mut *tx)
            .await?;
        added += 1;
    }
    tx.commit().await?;
    Ok(added)
}

pub async fn unchained(db: &PgPool) -> anyhow::Result<i64> {
    Ok(sqlx::query_scalar(concat!(unchained!(), " and ", old!()))
        .fetch_one(db)
        .await?)
}

pub async fn unchained_before(db: &PgPool, end: chrono::NaiveDate) -> anyhow::Result<i64> {
    Ok(sqlx::query_scalar(concat!(
        unchained!(),
        " and e.at < $1::date::timestamp at time zone 'UTC'"
    ))
    .bind(end)
    .fetch_one(db)
    .await?)
}

pub async fn starts_by(db: &PgPool, day: chrono::NaiveDate) -> anyhow::Result<bool> {
    Ok(sqlx::query_scalar(
        "select exists (select from audit.entries \
         where at < ($1::date + 1)::timestamp at time zone 'UTC')",
    )
    .bind(day)
    .fetch_one(db)
    .await?)
}

pub async fn check(db: &PgPool) -> anyhow::Result<usize> {
    extend_all(db).await?;
    let waiting = unchained(db).await?;
    anyhow::ensure!(waiting == 0, "{waiting} old entries are not chained yet");
    let rows: Vec<(i64, Vec<u8>, Option<String>)> = sqlx::query_as(
        "select c.position, c.hash, to_jsonb(e)::text from worker.chain c \
         left join audit.entries e on e.position = c.position order by c.position",
    )
    .fetch_all(db)
    .await?;
    let mut hash = vec![0; 32];
    for (position, kept, text) in &rows {
        let text = text
            .as_deref()
            .with_context(|| format!("entry {position} was removed"))?;
        hash = link(&hash, text);
        anyhow::ensure!(hash == *kept, "entry {position} was changed");
    }
    Ok(rows.len())
}

pub async fn hash_at(db: &PgPool, position: i64) -> anyhow::Result<Option<Vec<u8>>> {
    Ok(
        sqlx::query_scalar("select hash from worker.chain where position = $1")
            .bind(position)
            .fetch_optional(db)
            .await?,
    )
}
