use access::{Actor, Role};
use audit::{Action, Entry, recent, record};
use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use sqlx::PgPool;
use tower::ServiceExt;
use uuid::Uuid;

fn doctor() -> Actor {
    Actor {
        person: Uuid::now_v7(),
        role: Role::Doctor,
        hospital: None,
        emergency_reason: None,
    }
}

fn entry<'a>(
    actor: &'a Actor,
    action: Action,
    record: Uuid,
    fields: &'a [&'static str],
) -> Entry<'a> {
    Entry {
        actor,
        action,
        part: "patients",
        record,
        patient: None,
        fields,
        reason: None,
    }
}

async fn count(db: &PgPool) -> i64 {
    sqlx::query_scalar("select count(*) from audit.entries")
        .fetch_one(db)
        .await
        .unwrap()
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn an_entry_is_saved_with_its_change(db: PgPool) {
    let actor = doctor();
    let subject = Uuid::now_v7();
    let mut tx = db.begin().await.unwrap();
    record(&mut tx, entry(&actor, Action::Changed, subject, &["phone"]))
        .await
        .unwrap();
    tx.commit().await.unwrap();
    let found = recent(&db, subject, 10).await.unwrap();
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].action, "changed");
    assert_eq!(found[0].person, actor.person);
    assert_eq!(found[0].role, "doctor");
    assert_eq!(found[0].fields, ["phone"]);
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn a_rolled_back_change_leaves_no_entry(db: PgPool) {
    let mut tx = db.begin().await.unwrap();
    record(
        &mut tx,
        entry(&doctor(), Action::Created, Uuid::now_v7(), &[]),
    )
    .await
    .unwrap();
    tx.rollback().await.unwrap();
    assert_eq!(count(&db).await, 0);
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn an_entry_that_cannot_be_saved_is_an_error(db: PgPool) {
    sqlx::query("drop table audit.entries")
        .execute(&db)
        .await
        .unwrap();
    let mut tx = db.begin().await.unwrap();
    assert!(
        record(
            &mut tx,
            entry(&doctor(), Action::Changed, Uuid::now_v7(), &[])
        )
        .await
        .is_err()
    );
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn a_view_is_recorded(db: PgPool) {
    let subject = Uuid::now_v7();
    let mut tx = db.begin().await.unwrap();
    record(&mut tx, entry(&doctor(), Action::Viewed, subject, &[]))
        .await
        .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(recent(&db, subject, 10).await.unwrap()[0].action, "viewed");
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn entries_cannot_be_changed_or_removed(db: PgPool) {
    let mut tx = db.begin().await.unwrap();
    record(
        &mut tx,
        entry(&doctor(), Action::Changed, Uuid::now_v7(), &[]),
    )
    .await
    .unwrap();
    tx.commit().await.unwrap();
    assert!(
        sqlx::query("update audit.entries set part = 'x'")
            .execute(&db)
            .await
            .is_err()
    );
    assert!(
        sqlx::query("delete from audit.entries")
            .execute(&db)
            .await
            .is_err()
    );
    assert!(
        sqlx::query("truncate audit.entries")
            .execute(&db)
            .await
            .is_err()
    );
    assert_eq!(count(&db).await, 1);
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn passwords_and_codes_are_refused(db: PgPool) {
    for field in [
        "password",
        "new_password",
        "sign_in_code",
        "Token",
        "secret",
    ] {
        let mut tx = db.begin().await.unwrap();
        let fields = [field];
        let refused = record(
            &mut tx,
            entry(&doctor(), Action::Changed, Uuid::now_v7(), &fields),
        )
        .await;
        assert!(refused.is_err(), "{field}");
    }
    assert_eq!(count(&db).await, 0);
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn recent_lists_one_record_newest_first_up_to_the_limit(db: PgPool) {
    let actor = doctor();
    let subject = Uuid::now_v7();
    let other = Uuid::now_v7();
    let mut tx = db.begin().await.unwrap();
    for field in ["a", "b", "c"] {
        let fields = [field];
        record(&mut tx, entry(&actor, Action::Changed, subject, &fields))
            .await
            .unwrap();
    }
    record(&mut tx, entry(&actor, Action::Changed, other, &["z"]))
        .await
        .unwrap();
    tx.commit().await.unwrap();
    let found = recent(&db, subject, 2).await.unwrap();
    let names: Vec<_> = found.iter().map(|e| e.fields[0].as_str()).collect();
    assert_eq!(names, ["c", "b"]);
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn the_list_needs_a_signed_in_person(db: PgPool) {
    let answer = audit::router()
        .with_state(platform::testing::app(db).await)
        .oneshot(
            Request::get(format!("/audit/{}", Uuid::now_v7()))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(answer.status(), StatusCode::UNAUTHORIZED);
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn the_list_is_refused_when_access_refuses(db: PgPool) {
    let mut request = Request::get(format!("/audit/{}", Uuid::now_v7()))
        .body(Body::empty())
        .unwrap();
    request.extensions_mut().insert(doctor());
    let answer = audit::router()
        .with_state(platform::testing::app(db.clone()).await)
        .oneshot(request)
        .await
        .unwrap();
    assert_eq!(answer.status(), StatusCode::FORBIDDEN);
    assert_eq!(count(&db).await, 0);
}
