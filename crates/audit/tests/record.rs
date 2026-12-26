use access::{Actor, Role};
use audit::{Action, Entry, record};
use sqlx::PgPool;
use uuid::Uuid;

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn history_that_is_not_saved_is_an_error(db: PgPool) {
    let actor = Actor {
        person: Uuid::now_v7(),
        role: Role::Doctor,
        hospital: None,
        emergency_reason: None,
    };
    let entry = Entry {
        actor: &actor,
        action: Action::Viewed,
        part: "patients",
        record: Uuid::now_v7(),
        patient: None,
        fields: &[],
        reason: None,
    };
    let mut tx = db.begin().await.unwrap();
    assert!(record(&mut tx, entry).await.is_err());
}
