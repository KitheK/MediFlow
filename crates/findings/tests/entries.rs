use access::{Actor, Role};
use axum::{
    Extension, Router,
    body::Body,
    http::{Method, Request, StatusCode},
    routing::get,
};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;
use uuid::Uuid;

async fn migrated(db: &PgPool) -> Uuid {
    platform::MIGRATOR.run(db).await.unwrap();
    audit::MIGRATOR.run(db).await.unwrap();
    patients::MIGRATOR.run(db).await.unwrap();
    findings::MIGRATOR.run(db).await.unwrap();
    let id = Uuid::now_v7();
    sqlx::query(
        "insert into patients.patients (id, first_name, last_name, birth_date, sex) \
         values ($1, 'Amara', 'Testwell', '1985-03-14', 'female')",
    )
    .bind(id)
    .execute(db)
    .await
    .unwrap();
    id
}

fn actor(role: Role) -> Actor {
    Actor {
        person: Uuid::from_u128(0x201),
        role,
        hospital: Some(Uuid::from_u128(1)),
        emergency_reason: None,
    }
}

async fn call(
    db: &PgPool,
    role: Role,
    method: Method,
    path: &str,
    body: Value,
) -> (StatusCode, Value) {
    let request = Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let answer = findings::router()
        .layer(Extension(actor(role)))
        .with_state(platform::testing::app(db.clone()).await)
        .oneshot(request)
        .await
        .unwrap();
    let status = answer.status();
    let bytes = answer.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn add(db: &PgPool, patient: Uuid, kind: &str, body: Value) -> (StatusCode, Value) {
    let path = format!("/patients/{patient}/clinical/{kind}");
    call(db, Role::Nurse, Method::POST, &path, body).await
}

async fn listed(db: &PgPool, patient: Uuid, kind: &str) -> Value {
    let path = format!("/patients/{patient}/clinical/{kind}");
    call(db, Role::Doctor, Method::GET, &path, Value::Null)
        .await
        .1["items"][0]
        .clone()
}

fn asthma() -> Value {
    json!({
        "code": {"system": "mediflow-sample", "value": "CON-ASTHMA"},
        "name": "Asthma", "on_date": "2024-05-02",
        "source": {"type": "staff", "name": "Example Clinic"}
    })
}

fn request() -> Value {
    json!({
        "code": {"system": "mediflow-sample", "value": "TST-CBC"},
        "name": "Blood count", "on_date": "2026-12-20", "source": {"type": "staff", "name": null}
    })
}

fn result() -> Value {
    json!({
        "code": {"system": "mediflow-sample", "value": "TST-CBC"},
        "name": "White cells", "on_date": "2026-12-21",
        "source": {"type": "laboratory", "name": "Example Lab"},
        "value": "6.2", "unit": "10^9/L", "normal_range": "4.0-10.0"
    })
}

#[sqlx::test(migrations = false)]
async fn an_entry_is_added_with_the_author_history_and_an_event(db: PgPool) {
    let patient = migrated(&db).await;
    let (status, entry) = add(&db, patient, "condition", asthma()).await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(entry["version"], 1);
    assert_eq!(entry["status"], "active");
    assert_eq!(entry["author_id"], Uuid::from_u128(0x201).to_string());
    assert_eq!(entry["code"]["value"], "CON-ASTHMA");
    let id: Uuid = entry["id"].as_str().unwrap().parse().unwrap();
    assert_eq!(id.get_version_num(), 7);
    let logged: i64 = sqlx::query_scalar(
        "select count(*) from audit.entries where record = $1 and action = 'created' and patient = $2",
    )
    .bind(id)
    .bind(patient)
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(logged, 1);
    let events: Vec<(String, Value)> =
        sqlx::query_as("select kind, data from platform.events")
            .fetch_all(&db)
            .await
            .unwrap();
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].0, "record.changed");
    assert_eq!(
        events[0].1,
        json!({
            "patient_id": patient, "record_id": id,
            "actor_id": Uuid::from_u128(0x201), "version": 1
        })
    );
    assert_eq!(listed(&db, patient, "condition").await["name"], "Asthma");
    let kept: i64 = sqlx::query_scalar("select count(*) from findings.entries where id = $1")
        .bind(id)
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(kept, 1);
}

#[sqlx::test(migrations = false)]
async fn a_result_keeps_its_unit_and_normal_range(db: PgPool) {
    let patient = migrated(&db).await;
    let (status, _) = add(&db, patient, "test_result", result()).await;
    assert_eq!(status, StatusCode::CREATED);
    let shown = listed(&db, patient, "test_result").await;
    assert_eq!(shown["value"], "6.2");
    assert_eq!(shown["unit"], "10^9/L");
    assert_eq!(shown["normal_range"], "4.0-10.0");
    let mut without = result();
    without.as_object_mut().unwrap().remove("value");
    assert_eq!(
        add(&db, patient, "test_result", without).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
}

#[sqlx::test(migrations = false)]
async fn empty_fields_that_belong_to_another_kind_are_accepted(db: PgPool) {
    let patient = migrated(&db).await;
    let mut body = asthma();
    for field in ["severity", "dose", "request_id", "value", "unit"] {
        body[field] = Value::Null;
    }
    let (status, _) = add(&db, patient, "condition", body).await;
    assert_eq!(status, StatusCode::CREATED);
}

#[sqlx::test(migrations = false)]
async fn entries_that_do_not_fit_are_refused(db: PgPool) {
    let patient = migrated(&db).await;
    let mut unknown = asthma();
    unknown["code"]["value"] = json!("CON-NOPE");
    let mut dose = asthma();
    dose["dose"] = json!("5 mg");
    let mut unit = request();
    unit["unit"] = json!("mg");
    let mut linked = result();
    linked["request_id"] = json!(Uuid::now_v7());
    let mut author = asthma();
    author["author_id"] = json!(Uuid::now_v7());
    let mut bad_date = asthma();
    bad_date["on_date"] = json!("yesterday");
    for body in [unknown, dose, author, bad_date] {
        assert_eq!(
            add(&db, patient, "condition", body).await.0,
            StatusCode::UNPROCESSABLE_ENTITY
        );
    }
    assert_eq!(
        add(&db, patient, "test_request", unit).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        add(&db, patient, "test_result", linked).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    assert_eq!(
        add(&db, patient, "vaccination", asthma()).await.0,
        StatusCode::UNPROCESSABLE_ENTITY
    );
    let stored: i64 = sqlx::query_scalar("select count(*) from findings.entries")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(stored, 0);
}

#[sqlx::test(migrations = false)]
async fn only_clinical_staff_reach_the_kinds_findings_owns(db: PgPool) {
    let patient = migrated(&db).await;
    let path = format!("/patients/{patient}/clinical/condition");
    let (status, _) = call(&db, Role::Viewer, Method::GET, &path, Value::Null).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = call(
        &db,
        Role::Nurse,
        Method::GET,
        &format!("/patients/{patient}/clinical/allergy"),
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = call(
        &db,
        Role::Nurse,
        Method::GET,
        &format!("/patients/{}/clinical/condition", Uuid::now_v7()),
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, page) = call(&db, Role::Nurse, Method::GET, &path, Value::Null).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(page["items"], json!([]));
}

#[sqlx::test(migrations = false)]
async fn the_kinds_sit_beside_an_address_for_any_kind(db: PgPool) {
    let patient = migrated(&db).await;
    let any = Router::new().route(
        "/patients/{patient_id}/clinical/{kind}",
        get(|| async { StatusCode::IM_A_TEAPOT }),
    );
    let both = any
        .merge(findings::router())
        .layer(Extension(actor(Role::Nurse)))
        .with_state(platform::testing::app(db.clone()).await);
    for (kind, expected) in [
        ("condition", StatusCode::OK),
        ("procedure", StatusCode::OK),
        ("vaccination", StatusCode::OK),
        ("test_request", StatusCode::OK),
        ("test_result", StatusCode::OK),
        ("allergy", StatusCode::IM_A_TEAPOT),
    ] {
        let request = Request::get(format!("/patients/{patient}/clinical/{kind}"))
            .body(Body::empty())
            .unwrap();
        let answer = both.clone().oneshot(request).await.unwrap();
        assert_eq!(answer.status(), expected, "{kind}");
    }
}

#[sqlx::test(migrations = false)]
async fn a_list_is_newest_first_and_pages(db: PgPool) {
    let patient = migrated(&db).await;
    for _ in 0..3 {
        add(&db, patient, "condition", asthma()).await;
    }
    let path = format!("/patients/{patient}/clinical/condition?limit=2");
    let (_, first) = call(&db, Role::Nurse, Method::GET, &path, Value::Null).await;
    assert_eq!(first["items"].as_array().unwrap().len(), 2);
    let next = first["next"].as_str().unwrap();
    let (_, second) = call(
        &db,
        Role::Nurse,
        Method::GET,
        &format!("{path}&after={next}"),
        Value::Null,
    )
    .await;
    assert_eq!(second["items"].as_array().unwrap().len(), 1);
    assert_eq!(second["next"], Value::Null);
    assert!(first["items"][0]["id"].as_str() > first["items"][1]["id"].as_str());
}
