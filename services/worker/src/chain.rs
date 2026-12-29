use anyhow::Context;
use sha2::{Digest, Sha256};
use sqlx::PgPool;

const LOCK: i64 = 7302;

pub fn link(before: &[u8], entry: &str) -> Vec<u8> {
    let mut hasher = Sha256::new();
    hasher.update(before);
    hasher.update(entry.as_bytes());
    hasher.finalize().to_vec()
}

pub async fn extend(db: &PgPool, batch: i64) -> anyhow::Result<usize> {
    let mut tx = db.begin().await?;
    let locked: bool = sqlx::query_scalar("select pg_try_advisory_xact_lock($1)")
        .bind(LOCK)
        .fetch_one(&mut *tx)
        .await?;
    if !locked {
        return Ok(0);
    }
    let (last, mut hash): (i64, Vec<u8>) =
        sqlx::query_as("select position, hash from worker.chain order by position desc limit 1")
            .fetch_optional(&mut *tx)
            .await?
            .unwrap_or((0, vec![0; 32]));
    let rows: Vec<(i64, String, bool)> = sqlx::query_as(
        "select e.position, to_jsonb(e)::text, e.at < now() - interval '1 minute' \
         from audit.entries e where e.position > $1 order by e.position limit $2",
    )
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

pub async fn check(db: &PgPool) -> anyhow::Result<usize> {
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
