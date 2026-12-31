use access::Actor;
use audit::Action;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{PgPool, PgTransaction};
use uuid::Uuid;

use crate::{index::LOCK, matches};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Decision {
    Join,
    Reject,
    Undo,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Decide {
    pub decision: Decision,
    pub version: i32,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct Proposal {
    pub id: Uuid,
    pub version: i32,
    pub status: String,
    pub first_patient_id: Uuid,
    pub second_patient_id: Uuid,
    pub score: f64,
    pub decided_by: Option<Uuid>,
    pub decided_at: Option<DateTime<Utc>>,
    #[serde(skip)]
    pub seq: i64,
}

pub enum Refusal {
    NotFound,
    Outdated,
    Wrong,
    Failed(sqlx::Error),
}

impl From<sqlx::Error> for Refusal {
    fn from(error: sqlx::Error) -> Refusal {
        Refusal::Failed(error)
    }
}

macro_rules! select {
    ($($rest:literal),*) => {
        concat!(
            "select id, version, status, first_patient_id, second_patient_id, score, \
             decided_by, decided_at, seq from mpi.matches ",
            $($rest),*
        )
    };
}

pub async fn list(
    tx: &mut PgTransaction<'_>,
    status: Option<&str>,
    after: Option<i64>,
    limit: i64,
) -> sqlx::Result<Vec<Proposal>> {
    sqlx::query_as(select!(
        "where ($1::text is null or status = $1) \
         and ($2::bigint is null or seq < $2) order by seq desc limit $3"
    ))
    .bind(status)
    .bind(after)
    .bind(limit)
    .fetch_all(&mut **tx)
    .await
}

pub async fn decide(
    db: &PgPool,
    actor: &Actor,
    id: Uuid,
    sent: &Decide,
) -> Result<Proposal, Refusal> {
    let mut tx = db.begin().await?;
    sqlx::query("select pg_advisory_xact_lock($1)")
        .bind(LOCK)
        .execute(&mut *tx)
        .await?;
    let found: Option<Proposal> = sqlx::query_as(select!("where id = $1 for update"))
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?;
    let found = found.ok_or(Refusal::NotFound)?;
    if found.version != sent.version {
        return Err(Refusal::Outdated);
    }
    let (first, second) = (found.first_patient_id, found.second_patient_id);
    match (&sent.decision, found.status.as_str()) {
        (Decision::Join, "proposed") => {
            matches::join(&mut tx, id, first, second, Some(actor)).await?;
        }
        (Decision::Reject, "proposed") => reject(&mut tx, actor, id).await?,
        (Decision::Undo, "joined") => undo(&mut tx, actor, id, first).await?,
        _ => return Err(Refusal::Wrong),
    }
    let after = sqlx::query_as(select!("where id = $1"))
        .bind(id)
        .fetch_one(&mut *tx)
        .await?;
    matches::log_as(
        &mut tx,
        actor,
        Action::Changed,
        "match",
        id,
        first,
        &["status"],
    )
    .await?;
    tx.commit().await?;
    Ok(after)
}

async fn reject(tx: &mut PgTransaction<'_>, actor: &Actor, id: Uuid) -> sqlx::Result<()> {
    sqlx::query(
        "update mpi.matches set status = 'rejected', version = version + 1, decided_by = $2, \
         decided_at = now() where id = $1",
    )
    .bind(id)
    .bind(actor.person)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

async fn undo(
    tx: &mut PgTransaction<'_>,
    actor: &Actor,
    id: Uuid,
    first: Uuid,
) -> Result<(), Refusal> {
    let (moved, previous): (Vec<Uuid>, Option<Uuid>) =
        sqlx::query_as("select moved, previous_national_id from mpi.matches where id = $1")
            .bind(id)
            .fetch_one(&mut **tx)
            .await?;
    let numbers: i64 = sqlx::query_scalar(
        "select count(distinct national_id) from mpi.records where patient_id = any($1)",
    )
    .bind(&moved)
    .fetch_one(&mut **tx)
    .await?;
    if numbers > 1 {
        return Err(Refusal::Wrong);
    }
    if let Some(previous) = previous.filter(|_| !moved.is_empty()) {
        sqlx::query("update mpi.records set national_id = $2 where patient_id = any($1)")
            .bind(&moved)
            .bind(previous)
            .execute(&mut **tx)
            .await?;
    }
    let version: i32 = sqlx::query_scalar(
        "update mpi.matches set status = 'undone', version = version + 1, decided_by = $2, \
         decided_at = now() where id = $1 returning version",
    )
    .bind(id)
    .bind(actor.person)
    .fetch_one(&mut **tx)
    .await?;
    for patient in moved {
        let entry = matches::log_as(
            tx,
            actor,
            Action::Changed,
            "national_id",
            patient,
            patient,
            &["national_id"],
        );
        entry.await?;
    }
    matches::announce(tx, "match.undone", id, first, version, Some(actor.person)).await?;
    Ok(())
}
