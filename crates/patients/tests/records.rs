use access::{Actor, Role};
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

fn actor(role: Role) -> Actor {
    Actor {
        person: Uuid::now_v7(),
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
    let answer = patients::router()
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

fn amara() -> Value {
    json!({"first_name": "Amara", "last_name": "Testwell", "birth_date": "1985-03-14", "sex": "female"})
}

async fn register(db: &PgPool, body: Value) -> (StatusCode, Value) {
    call(db, Role::Nurse, Method::POST, "/patients", body).await
}

async fn registered(db: &PgPool) -> Value {
    let (status, patient) = register(db, amara()).await;
    assert_eq!(status, StatusCode::CREATED);
    patient
}

fn path(patient: &Value, tail: &str) -> String {
    format!("/patients/{}{tail}", patient["id"].as_str().unwrap())
}

#[sqlx::test(migrations = false)]
async fn a_patient_is_registered_with_history_and_an_event(db: PgPool) {
    migrated(&db).await;
    let patient = registered(&db).await;
    assert_eq!(patient["version"], 1);
    assert_eq!(patient["archived"], false);
    let id: Uuid = patient["id"].as_str().unwrap().parse().unwrap();
    assert_eq!(id.get_version_num(), 7);
    let history: Vec<(String, Vec<String>)> =
        sqlx::query_as("select action, fields from audit.entries where record = $1")
            .bind(id)
            .fetch_all(&db)
            .await
            .unwrap();
    assert_eq!(history, [("created".to_string(), vec![])]);
    let kinds: Vec<String> =
        sqlx::query_scalar("select kind from platform.events where subject = $1")
            .bind(id)
            .fetch_all(&db)
            .await
            .unwrap();
    assert_eq!(kinds, ["patient.created"]);
}

#[sqlx::test(migrations = false)]
async fn a_duplicate_name_and_birth_date_asks_for_confirmation(db: PgPool) {
    migrated(&db).await;
    registered(&db).await;
    let mut twin = amara();
    twin["first_name"] = json!("  AMARA ");
    let (status, error) = register(&db, twin.clone()).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(error["code"], "possible_duplicate");
    twin["confirm_duplicate"] = json!(true);
    assert_eq!(register(&db, twin).await.0, StatusCode::CREATED);
    let mut other_day = amara();
    other_day["birth_date"] = json!("1985-03-15");
    assert_eq!(register(&db, other_day).await.0, StatusCode::CREATED);
}

#[sqlx::test(migrations = false)]
async fn opening_a_patient_is_recorded_and_an_unknown_one_is_404(db: PgPool) {
    migrated(&db).await;
    let patient = registered(&db).await;
    let (status, opened) = call(
        &db,
        Role::Doctor,
        Method::GET,
        &path(&patient, ""),
        json!(null),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(opened, patient);
    let viewed: i64 =
        sqlx::query_scalar("select count(*) from audit.entries where action = 'viewed'")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(viewed, 1);
    let missing = format!("/patients/{}", Uuid::now_v7());
    assert_eq!(
        call(&db, Role::Doctor, Method::GET, &missing, json!(null))
            .await
            .0,
        StatusCode::NOT_FOUND
    );
}

#[sqlx::test(migrations = false)]
async fn only_nurses_doctors_and_admins_reach_patients(db: PgPool) {
    migrated(&db).await;
    let patient = registered(&db).await;
    for role in [Role::Manager, Role::Analyst, Role::Viewer, Role::Patient] {
        let calls = [
            (Method::POST, "/patients".to_string(), amara()),
            (Method::GET, path(&patient, ""), json!(null)),
        ];
        for (method, url, body) in calls {
            assert_eq!(
                call(&db, role, method, &url, body).await.0,
                StatusCode::FORBIDDEN
            );
        }
    }
    for role in [Role::Nurse, Role::Doctor, Role::Admin] {
        assert_eq!(
            call(&db, role, Method::GET, &path(&patient, ""), json!(null))
                .await
                .0,
            StatusCode::OK
        );
    }
}

#[sqlx::test(migrations = false)]
async fn bad_fields_are_named_without_their_values(db: PgPool) {
    migrated(&db).await;
    let mut bad = amara();
    bad["first_name"] = json!("   ");
    bad["birth_date"] = json!("2999-01-01");
    bad["email"] = json!("not an email");
    let (status, error) = register(&db, bad).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    let fields: Vec<_> = error["fields"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f["field"].as_str().unwrap())
        .collect();
    assert_eq!(fields, ["first_name", "birth_date", "email"]);
    assert!(!error.to_string().contains("not an email"));
}

#[sqlx::test(migrations = false)]
async fn a_medical_record_number_belongs_to_one_patient(db: PgPool) {
    migrated(&db).await;
    let mut first = amara();
    first["medical_record_number"] = json!("MRN-0001");
    assert_eq!(register(&db, first.clone()).await.0, StatusCode::CREATED);
    first["confirm_duplicate"] = json!(true);
    let (status, error) = register(&db, first).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(error["fields"][0]["field"], "medical_record_number");
}

#[sqlx::test(migrations = false)]
async fn a_bad_type_is_refused_without_echoing_it(db: PgPool) {
    migrated(&db).await;
    let mut bad = amara();
    bad["confirm_duplicate"] = json!("Amara");
    bad["sex"] = json!("Amara");
    let (status, error) = register(&db, bad).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(!error.to_string().contains("Amara\""));
    let fields: Vec<_> = error["fields"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f["field"].as_str().unwrap())
        .collect();
    assert_eq!(fields, ["sex", "confirm_duplicate"]);
    let (status, error) = register(&db, json!("Amara")).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(!error.to_string().contains("Amara"));
}

#[sqlx::test(migrations = false)]
async fn a_name_in_the_address_is_not_echoed(db: PgPool) {
    migrated(&db).await;
    let (status, error) = call(
        &db,
        Role::Doctor,
        Method::GET,
        "/patients/Amara%20Testwell",
        json!(null),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert!(!error.to_string().contains("Amara"));
}

#[sqlx::test(migrations = false)]
async fn two_overlapping_registers_do_not_both_skip_the_question(db: PgPool) {
    migrated(&db).await;
    let (first, second) = tokio::join!(register(&db, amara()), register(&db, amara()));
    let mut statuses = [first.0, second.0];
    statuses.sort();
    assert_eq!(statuses, [StatusCode::CREATED, StatusCode::CONFLICT]);
}
