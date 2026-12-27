use chrono::{DateTime, Utc};
use platform::{Event, MIGRATOR, publish, testing};
use sqlx::PgPool;

async fn saved(db: &PgPool) -> i64 {
    sqlx::query_scalar("select count(*) from platform.events")
        .fetch_one(db)
        .await
        .unwrap()
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn an_event_is_saved_with_the_change(db: PgPool) {
    let event = Event {
        at: DateTime::from_timestamp(1_800_000_000, 0).unwrap(),
        data: serde_json::json!({"count": 2}),
        ..testing::event()
    };
    let mut tx = db.begin().await.unwrap();
    publish(&mut tx, event.clone()).await.unwrap();
    assert_eq!(saved(&db).await, 0);
    tx.commit().await.unwrap();

    let row: (
        uuid::Uuid,
        String,
        uuid::Uuid,
        DateTime<Utc>,
        serde_json::Value,
    ) = sqlx::query_as("select id, kind, subject, at, data from platform.events")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(
        row,
        (event.id, event.kind, event.subject, event.at, event.data)
    );
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn an_event_is_dropped_with_the_change(db: PgPool) {
    let mut tx = db.begin().await.unwrap();
    publish(&mut tx, testing::event()).await.unwrap();
    tx.rollback().await.unwrap();
    assert_eq!(saved(&db).await, 0);
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn the_same_event_is_not_saved_twice(db: PgPool) {
    let event = testing::event();
    let mut tx = db.begin().await.unwrap();
    publish(&mut tx, event.clone()).await.unwrap();
    assert!(publish(&mut tx, event).await.is_err());
}

#[sqlx::test(migrator = "MIGRATOR")]
async fn the_migrations_stay_in_their_own_schema(db: PgPool) {
    assert_eq!(testing::schemas(&db).await, ["platform"]);
}
