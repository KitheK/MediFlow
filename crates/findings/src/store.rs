use chrono::Utc;
use platform::Event;
use sqlx::{PgConnection, PgTransaction};
use uuid::Uuid;

use crate::model::{Entry, New};

pub async fn patient_exists(tx: &mut PgConnection, id: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar("select exists (select 1 from patients.patients where id = $1)")
        .bind(id)
        .fetch_one(tx)
        .await
}

pub async fn insert(
    tx: &mut PgConnection,
    patient: Uuid,
    kind: &str,
    new: &New,
    author: Uuid,
) -> sqlx::Result<Entry> {
    sqlx::query_as(
        "insert into findings.entries (id, patient_id, kind, code_system, code_value, name, on_date, \
         author_id, source_type, source_name, status, notes, value, unit, normal_range) \
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, coalesce($11, 'active'), $12, $13, $14, \
         $15) returning *",
    )
    .bind(Uuid::now_v7())
    .bind(patient)
    .bind(kind)
    .bind(&new.code.system)
    .bind(&new.code.value)
    .bind(&new.name)
    .bind(new.on_date)
    .bind(author)
    .bind(&new.source.kind)
    .bind(&new.source.name)
    .bind(&new.status)
    .bind(&new.notes)
    .bind(&new.value)
    .bind(&new.unit)
    .bind(&new.normal_range)
    .fetch_one(tx)
    .await
}

pub async fn list(
    tx: &mut PgConnection,
    patient: Uuid,
    kind: &str,
    after: Option<Uuid>,
    limit: i64,
) -> sqlx::Result<Vec<Entry>> {
    sqlx::query_as(
        "select * from findings.entries where patient_id = $1 and kind = $2 \
         and ($3::uuid is null or id < $3) order by id desc limit $4",
    )
    .bind(patient)
    .bind(kind)
    .bind(after)
    .bind(limit)
    .fetch_all(tx)
    .await
}

pub async fn announce(tx: &mut PgTransaction<'_>, actor: Uuid, entry: &Entry) -> sqlx::Result<()> {
    platform::publish(
        tx,
        Event {
            id: Uuid::now_v7(),
            kind: "record.changed".into(),
            subject: entry.patient_id,
            at: Utc::now(),
            data: serde_json::json!({
                "patient_id": entry.patient_id, "record_id": entry.id,
                "actor_id": actor, "version": entry.version,
            }),
        },
    )
    .await
}
