use cache::Cache;
use chrono::Utc;
use ed25519_dalek::SigningKey;
use sqlx::PgPool;
use uuid::Uuid;

use crate::{App, Event};

pub async fn app(db: PgPool) -> App {
    App {
        db,
        region: "north",
        cache: Cache::connect(None).await,
        pass_key: SigningKey::from_bytes(&[7; 32]).verifying_key(),
    }
}

pub fn event() -> Event {
    Event {
        id: Uuid::now_v7(),
        kind: "test.happened".into(),
        subject: Uuid::now_v7(),
        at: Utc::now(),
        data: serde_json::json!({}),
    }
}

pub async fn schemas(db: &PgPool) -> Vec<String> {
    sqlx::query_scalar(
        "select distinct schemaname::text from pg_tables \
         where schemaname not in ('pg_catalog', 'information_schema') order by 1",
    )
    .fetch_all(db)
    .await
    .expect("the test database answers")
}
