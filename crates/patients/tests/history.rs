use access::{Actor, Role, Service};
use axum::{
    Extension,
    body::Body,
    http::{Method, Request, StatusCode},
};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;
use uuid::Uuid;

async fn migrated(db: &PgPool) {
    platform::MIGRATOR.run(db).await.unwrap();
    audit::MIGRATOR.run(db).await.unwrap();
    patients::MIGRATOR.run(db).await.unwrap();
}

enum Caller {
    Person(Role, u128),
    Service(&'static str),
}

async fn call(
    db: &PgPool,
    who: Caller,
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
    let router = patients::router();
    let router = match who {
        Caller::Person(role, hospital) => router.layer(Extension(Actor {
            person: Uuid::now_v7(),
            role,
            hospital: Some(Uuid::from_u128(hospital)),
            emergency_reason: None,
        })),
        Caller::Service(name) => router.layer(Extension(Service { name: name.into() })),
    };
    let answer = router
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

async fn register(db: &PgPool, last: &str) -> Value {
    let body = json!({"first_name": "Amara", "last_name": last, "birth_date": "1985-03-14",
        "sex": "female", "phone": "+000 555 0101", "insurance_number": "INS-1"});
    let (status, patient) = call(
        db,
        Caller::Person(Role::Nurse, 1),
        Method::POST,
        "/patients",
        body,
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    patient
}

#[sqlx::test(migrations = false)]
async fn history_lists_changes_newest_first_without_values(db: PgPool) {
    migrated(&db).await;
    let patient = register(&db, "Testwell").await;
    let id = patient["id"].as_str().unwrap();
    let nurse = || Caller::Person(Role::Nurse, 1);
    let (status, _) = call(
        &db,
        nurse(),
        Method::PATCH,
        &format!("/patients/{id}"),
        json!({"version": 1, "phone": "+000 555 0999"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    call(
        &db,
        nurse(),
        Method::POST,
        &format!("/patients/{id}/contacts"),
        json!({"name": "Test Contact", "relationship": "sibling"}),
    )
    .await;
    let (status, page) = call(
        &db,
        nurse(),
        Method::GET,
        &format!("/patients/{id}/history"),
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let actions: Vec<_> = page["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["action"].as_str().unwrap())
        .collect();
    assert_eq!(actions, ["contact_added", "changed", "registered"]);
    assert_eq!(page["items"][1]["fields"], json!(["phone"]));
    assert_eq!(page["next"], Value::Null);
    let text = page.to_string();
    assert!(!text.contains("0999") && !text.contains("Testwell"));
    let (_, short) = call(
        &db,
        nurse(),
        Method::GET,
        &format!("/patients/{id}/history?limit=1"),
        Value::Null,
    )
    .await;
    assert_eq!(short["items"].as_array().unwrap().len(), 1);
    assert!(short["next"].is_string());
}

#[sqlx::test(migrations = false)]
async fn history_is_for_staff_and_known_patients_only(db: PgPool) {
    migrated(&db).await;
    let patient = register(&db, "Testwell").await;
    let path = format!("/patients/{}/history", patient["id"].as_str().unwrap());
    let (status, _) = call(
        &db,
        Caller::Person(Role::Viewer, 1),
        Method::GET,
        &path,
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let missing = format!("/patients/{}/history", Uuid::now_v7());
    let (status, _) = call(
        &db,
        Caller::Person(Role::Doctor, 1),
        Method::GET,
        &missing,
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = call(
        &db,
        Caller::Person(Role::Doctor, 1),
        Method::GET,
        "/patients/nope/history",
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[sqlx::test(migrations = false)]
async fn mpi_reads_matching_fields_and_unknown_ids_are_left_out(db: PgPool) {
    migrated(&db).await;
    let patient = register(&db, "Testwell").await;
    let ask = |ids: Value| json!({ "patient_ids": ids });
    let known = patient["id"].clone();
    let (status, found) = call(
        &db,
        Caller::Service("mpi"),
        Method::POST,
        "/internal/patients/matching-fields",
        ask(json!([known, Uuid::now_v7().to_string(), known])),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let list = found["patients"].as_array().unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0]["id"], patient["id"]);
    assert_eq!(list[0]["version"], patient["version"]);
    assert_eq!(list[0]["first_name"], "Amara");
    assert_eq!(list[0]["last_name"], "Testwell");
    assert_eq!(list[0]["birth_date"], "1985-03-14");
    assert_eq!(list[0]["address"], Value::Null);
    assert_eq!(list[0]["sex"], "female");
    assert_eq!(list[0]["phone"], "+000 555 0101");
    assert_eq!(list[0]["email"], Value::Null);
    assert!(list[0].get("insurance_number").is_none());
    assert!(list[0].get("medical_record_number").is_none());
    let readers: Vec<Uuid> = sqlx::query_scalar(
        "select person from audit.entries where part = 'matching_fields' and action = 'viewed' and record = $1::text::uuid",
    )
    .bind(patient["id"].as_str().unwrap())
    .fetch_all(&db)
    .await
    .unwrap();
    assert_eq!(readers.len(), 1);
    assert_eq!(readers[0].get_version_num(), 7);
}

#[sqlx::test(migrations = false)]
async fn history_pages_stay_full_after_contacts_are_listed(db: PgPool) {
    migrated(&db).await;
    let patient = register(&db, "Testwell").await;
    let id = patient["id"].as_str().unwrap();
    for _ in 0..5 {
        let (status, _) = call(
            &db,
            Caller::Person(Role::Nurse, 1),
            Method::GET,
            &format!("/patients/{id}/contacts"),
            Value::Null,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
    }
    let (status, page) = call(
        &db,
        Caller::Person(Role::Nurse, 1),
        Method::GET,
        &format!("/patients/{id}/history?limit=1"),
        Value::Null,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(page["items"].as_array().unwrap().len(), 1);
    assert_eq!(page["items"][0]["action"], "registered");
    assert!(page["next"].is_null());
}

#[sqlx::test(migrations = false)]
async fn matching_fields_refuse_other_callers_and_bad_lists(db: PgPool) {
    migrated(&db).await;
    let path = "/internal/patients/matching-fields";
    let body = json!({"patient_ids": [Uuid::now_v7().to_string()]});
    let (status, _) = call(
        &db,
        Caller::Service("gateway"),
        Method::POST,
        path,
        body.clone(),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = call(
        &db,
        Caller::Person(Role::Admin, 1),
        Method::POST,
        path,
        body,
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let repeated = Uuid::now_v7().to_string();
    for bad in [
        json!({"patient_ids": []}),
        json!({"patient_ids": (0..101).map(|_| repeated.clone()).collect::<Vec<_>>()}),
        json!({"patient_ids": ["x"]}),
        json!({"patient_ids": (0..101).map(|_| Uuid::now_v7().to_string()).collect::<Vec<_>>()}),
    ] {
        let (status, _) = call(&db, Caller::Service("mpi"), Method::POST, path, bad).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    }
}
