use access::{Actor, Role};
use audit::{Action, Entry, recent, record};
use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use sqlx::PgPool;
use tower::ServiceExt;
use uuid::Uuid;

const HOSPITAL: Uuid = Uuid::from_u128(1);

fn doctor() -> Actor {
    Actor {
        person: Uuid::now_v7(),
        role: Role::Doctor,
        hospital: Some(HOSPITAL),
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
    let found = recent(&db, subject, HOSPITAL, None, 10).await.unwrap();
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
    assert_eq!(
        recent(&db, subject, HOSPITAL, None, 10)
            .await
            .unwrap()[0]
            .action,
        "viewed"
    );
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
        "passcode",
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
    let found = recent(&db, subject, HOSPITAL, None, 2).await.unwrap();
    let names: Vec<_> = found.iter().map(|e| e.fields[0].as_str()).collect();
    assert_eq!(names, ["c", "b"]);
}

async fn ask(db: PgPool, actor: Option<Actor>, uri: String) -> (StatusCode, serde_json::Value) {
    let mut request = Request::get(uri).body(Body::empty()).unwrap();
    if let Some(actor) = actor {
        request.extensions_mut().insert(actor);
    }
    let answer = audit::router()
        .with_state(platform::testing::app(db).await)
        .oneshot(request)
        .await
        .unwrap();
    let status = answer.status();
    let bytes = http_body_util::BodyExt::collect(answer.into_body())
        .await
        .unwrap()
        .to_bytes();
    (status, serde_json::from_slice(&bytes).unwrap_or_default())
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn the_list_needs_a_signed_in_person(db: PgPool) {
    let uri = format!("/history/records/{}", Uuid::now_v7());
    let (status, _) = ask(db, None, uri).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn only_nurses_doctors_and_admins_may_list(db: PgPool) {
    for role in [Role::Patient, Role::Manager, Role::Analyst, Role::Viewer] {
        let mut actor = doctor();
        actor.role = role;
        let uri = format!("/history/records/{}", Uuid::now_v7());
        let page = audit::page(&db, &actor, Uuid::now_v7(), None, None).await;
        assert!(matches!(page, Err(audit::Refusal::Denied)), "{role:?}");
        let (status, _) = ask(db.clone(), Some(actor), uri).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{role:?}");
    }
    assert_eq!(count(&db).await, 0);
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn staff_receive_the_newest_entries_in_pages(db: PgPool) {
    let writer = doctor();
    let subject = Uuid::now_v7();
    let mut tx = db.begin().await.unwrap();
    for field in ["a", "b", "c"] {
        let fields = [field];
        record(&mut tx, entry(&writer, Action::Changed, subject, &fields))
            .await
            .unwrap();
    }
    tx.commit().await.unwrap();
    let first = audit::page(&db, &doctor(), subject, None, Some(2))
        .await
        .unwrap();
    assert_eq!(first.items.len(), 2);
    assert_eq!(first.items[0].fields[0], "c");
    assert_eq!(first.items[1].fields[0], "b");
    assert_eq!(first.items[0].actor_id, writer.person);
    assert!(!first.items[0].emergency);
    let next = first.next.unwrap();
    let second = audit::page(&db, &doctor(), subject, Some(&next), Some(2))
        .await
        .unwrap();
    assert_eq!(second.items[0].fields[0], "a");
    assert!(second.next.is_none());
    let viewed: i64 = sqlx::query_scalar(
        "select count(*) from audit.entries where record = $1 and action = 'viewed'",
    )
    .bind(subject)
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(viewed, 2);
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn nurses_and_admins_may_list_too(db: PgPool) {
    let subject = Uuid::now_v7();
    for role in [Role::Nurse, Role::Admin] {
        let mut actor = doctor();
        actor.role = role;
        let page = audit::page(&db, &actor, subject, None, None).await;
        assert!(page.is_ok(), "{role:?}");
    }
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn the_route_asks_access_before_reading(db: PgPool) {
    let mut writer = doctor();
    writer.emergency_reason = Some(" ".into());
    let subject = Uuid::now_v7();
    let uri = format!("/history/records/{subject}");
    let (status, _) = ask(db.clone(), Some(writer), uri).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(count(&db).await, 0);
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn a_secret_in_the_reason_is_refused(db: PgPool) {
    let actor = doctor();
    let mut tx = db.begin().await.unwrap();
    let mut item = entry(&actor, Action::Changed, Uuid::now_v7(), &["phone"]);
    item.reason = Some("the password is hunter2");
    assert!(record(&mut tx, item).await.is_err());
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn a_bad_cursor_is_refused(db: PgPool) {
    let refused = audit::page(&db, &doctor(), Uuid::now_v7(), Some("x"), None).await;
    assert!(matches!(refused, Err(audit::Refusal::Unreadable)));
    assert_eq!(count(&db).await, 0);
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn staff_never_see_entries_of_another_hospital(db: PgPool) {
    let subject = Uuid::now_v7();
    let mut tx = db.begin().await.unwrap();
    record(&mut tx, entry(&doctor(), Action::Changed, subject, &["a"]))
        .await
        .unwrap();
    tx.commit().await.unwrap();
    let mut elsewhere = doctor();
    elsewhere.hospital = Some(Uuid::from_u128(2));
    let page = audit::page(&db, &elsewhere, subject, None, None)
        .await
        .unwrap();
    assert!(page.items.is_empty());
    let own = audit::page(&db, &doctor(), subject, None, None)
        .await
        .unwrap();
    assert_eq!(own.items.len(), 1);
    assert_eq!(own.items[0].fields[0], "a");
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn staff_without_a_hospital_are_refused(db: PgPool) {
    let mut actor = doctor();
    actor.hospital = None;
    let page = audit::page(&db, &actor, Uuid::now_v7(), None, None).await;
    assert!(matches!(page, Err(audit::Refusal::Denied)));
    assert_eq!(count(&db).await, 0);
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn typed_reasons_are_kept_without_passwords_or_codes(db: PgPool) {
    let mut actor = doctor();
    actor.emergency_reason = Some(
        "Code blue, unconscious, hunter2 MFP1.AAECAwQFBgcICQoLDA0ODw.59956680.doXj 482913".into(),
    );
    let mut item = entry(&actor, Action::Viewed, Uuid::now_v7(), &[]);
    item.reason = Some("Moved to ward 4, hunter2");
    let mut tx = db.begin().await.unwrap();
    record(&mut tx, item).await.unwrap();
    tx.commit().await.unwrap();
    let saved: (String, String) =
        sqlx::query_as("select reason, emergency_reason from audit.entries")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(saved.0, "Moved to ward 4, [removed]");
    assert_eq!(
        saved.1,
        "Code blue, unconscious, [removed] [removed] [removed]"
    );
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn an_emergency_is_recorded_even_when_its_reason_names_a_password(db: PgPool) {
    let mut actor = doctor();
    actor.emergency_reason = Some("my password is correcthorse".into());
    let mut tx = db.begin().await.unwrap();
    record(&mut tx, entry(&actor, Action::Viewed, Uuid::now_v7(), &[]))
        .await
        .unwrap();
    tx.commit().await.unwrap();
    let saved: String = sqlx::query_scalar("select emergency_reason from audit.entries")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(saved, "[removed]");
}
