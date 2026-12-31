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
         author_id, source_type, source_name, status, notes, value, unit, normal_range, severity, request_id) \
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, coalesce($11, 'active'), $12, $13, $14, \
         $15, $16, $17) returning *",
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
    .bind(&new.severity)
    .bind(new.link())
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

pub async fn keep_version(tx: &mut PgConnection, entry: Uuid, by: Uuid) -> sqlx::Result<()> {
    sqlx::query(
        "insert into findings.entry_versions (entry_id, version, snapshot, changed_by) \
         select id, version, to_jsonb(e), $2 from findings.entries e where id = $1",
    )
    .bind(entry)
    .bind(by)
    .execute(tx)
    .await?;
    Ok(())
}

pub async fn find(
    tx: &mut PgConnection,
    patient: Uuid,
    kind: &str,
    id: Uuid,
) -> sqlx::Result<Option<Entry>> {
    sqlx::query_as("select * from findings.entries where id = $1 and patient_id = $2 and kind = $3")
        .bind(id)
        .bind(patient)
        .bind(kind)
        .fetch_optional(tx)
        .await
}

pub async fn find_locked(
    tx: &mut PgConnection,
    patient: Uuid,
    kind: &str,
    id: Uuid,
) -> sqlx::Result<Option<Entry>> {
    sqlx::query_as(
        "select * from findings.entries where id = $1 and patient_id = $2 and kind = $3 for update",
    )
    .bind(id)
    .bind(patient)
    .bind(kind)
    .fetch_optional(tx)
    .await
}

pub async fn update(tx: &mut PgConnection, id: Uuid, new: &New) -> sqlx::Result<Entry> {
    sqlx::query_as(
        "update findings.entries set name = $2, on_date = $3, status = $4, notes = $5, severity = $6, \
         request_id = $7, value = $8, unit = $9, normal_range = $10, version = version + 1, \
         changed_at = now() where id = $1 returning *",
    )
    .bind(id)
    .bind(&new.name)
    .bind(new.on_date)
    .bind(&new.status)
    .bind(&new.notes)
    .bind(&new.severity)
    .bind(new.link())
    .bind(&new.value)
    .bind(&new.unit)
    .bind(&new.normal_range)
    .fetch_one(tx)
    .await
}

pub async fn resolve(tx: &mut PgConnection, id: Uuid) -> sqlx::Result<Entry> {
    sqlx::query_as(
        "update findings.entries set status = 'resolved', version = version + 1, changed_at = now() \
         where id = $1 returning *",
    )
    .bind(id)
    .fetch_one(tx)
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
