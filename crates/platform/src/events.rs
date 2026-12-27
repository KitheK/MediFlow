use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgTransaction;
use uuid::Uuid;

#[derive(Clone, Serialize, Deserialize)]
pub struct Event {
    pub id: Uuid,
    pub kind: String,
    pub subject: Uuid,
    pub at: DateTime<Utc>,
    pub data: serde_json::Value,
}

pub async fn publish(tx: &mut PgTransaction<'_>, event: Event) -> sqlx::Result<()> {
    sqlx::query(
        "insert into platform.events (id, kind, subject, at, data) values ($1, $2, $3, $4, $5)",
    )
    .bind(event.id)
    .bind(event.kind)
    .bind(event.subject)
    .bind(event.at)
    .bind(event.data)
    .execute(&mut **tx)
    .await?;
    Ok(())
}
