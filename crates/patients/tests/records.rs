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

async fn search(db: &PgPool, role: Role, path: &str, body: Value) -> (StatusCode, Value) {
    call(db, role, Method::POST, path, body).await
}

#[sqlx::test(migrations = false)]
async fn search_finds_by_name_prefix_birth_date_or_record_number(db: PgPool) {
    migrated(&db).await;
    let mut numbered = amara();
    numbered["medical_record_number"] = json!("MRN-0001");
    register(&db, numbered).await;
    let mut other = amara();
    other["first_name"] = json!("Bo_");
    other["last_name"] = json!("Other");
    register(&db, other).await;
    let count = |found: &Value| found["items"].as_array().unwrap().len();
    let by = |body: Value| {
        let db = db.clone();
        async move { search(&db, Role::Nurse, "/patients/search", body).await }
    };
    let (status, found) = by(json!({"last_name": " TEST"})).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(count(&found), 1);
    assert_eq!(found["items"][0]["first_name"], "Amara");
    assert!(found["items"][0].get("phone").is_none());
    assert_eq!(count(&by(json!({"birth_date": "1985-03-14"})).await.1), 2);
    assert_eq!(
        count(&by(json!({"medical_record_number": "MRN-0001"})).await.1),
        1
    );
    assert_eq!(count(&by(json!({"first_name": "_"})).await.1), 0);
    assert_eq!(count(&by(json!({"first_name": "bo_"})).await.1), 1);
    assert_eq!(count(&by(json!({"first_name": "%"})).await.1), 0);
    assert_eq!(count(&by(json!({"first_name": "Zed"})).await.1), 0);
}

#[sqlx::test(migrations = false)]
async fn search_hides_archived_pages_and_is_recorded(db: PgPool) {
    migrated(&db).await;
    for _ in 0..3 {
        let mut twin = amara();
        twin["confirm_duplicate"] = json!(true);
        register(&db, twin).await;
    }
    sqlx::query("update patients.patients set archived = true where id = (select id from patients.patients order by id limit 1)")
        .execute(&db)
        .await
        .unwrap();
    let body = json!({"last_name": "Testwell"});
    let (_, first) = search(&db, Role::Doctor, "/patients/search?limit=1", body.clone()).await;
    assert_eq!(first["items"].as_array().unwrap().len(), 1);
    let cursor = first["next"].as_str().unwrap().to_string();
    let (_, second) = search(
        &db,
        Role::Doctor,
        &format!("/patients/search?limit=1&after={cursor}"),
        body.clone(),
    )
    .await;
    assert_ne!(second["items"][0]["id"], first["items"][0]["id"]);
    assert_eq!(second["next"], Value::Null);
    let all = json!({"last_name": "Testwell", "include_archived": true});
    let (_, with_archived) = search(&db, Role::Admin, "/patients/search", all).await;
    assert_eq!(with_archived["items"].as_array().unwrap().len(), 3);
    let viewed: i64 =
        sqlx::query_scalar("select count(*) from audit.entries where action = 'viewed'")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(viewed, 1 + 1 + 3);
}

#[sqlx::test(migrations = false)]
async fn search_refuses_empty_unknown_and_unallowed_requests(db: PgPool) {
    migrated(&db).await;
    for body in [
        json!({}),
        json!({"last_name": "  "}),
        json!({"nickname": "Sam"}),
        json!({"medical_record_number": "9".repeat(51)}),
    ] {
        let (status, error) = search(&db, Role::Nurse, "/patients/search", body).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(error["code"], "invalid");
    }
    let bad_cursor = search(
        &db,
        Role::Nurse,
        "/patients/search?after=Testwell",
        json!({"last_name": "a"}),
    )
    .await;
    assert_eq!(bad_cursor.0, StatusCode::BAD_REQUEST);
    let manager = search(
        &db,
        Role::Manager,
        "/patients/search",
        json!({"last_name": "a"}),
    )
    .await;
    assert_eq!(manager.0, StatusCode::FORBIDDEN);
}

#[sqlx::test(migrations = false)]
async fn finding_one_patient_in_a_million_takes_under_50_ms(db: PgPool) {
    migrated(&db).await;
    sqlx::query(
        "insert into patients.patients (id, first_name, last_name, birth_date, sex, medical_record_number) \
         select gen_random_uuid(), 'First' || (n % 5000), 'Last' || (n % 20011), \
         date '1940-01-01' + (n % 30000), 'unknown', 'MRN-' || n \
         from generate_series(1, 1000000) as n",
    )
    .execute(&db)
    .await
    .unwrap();
    sqlx::query("analyze patients.patients")
        .execute(&db)
        .await
        .unwrap();
    let (first, last, born): (String, String, chrono::NaiveDate) = sqlx::query_as(
        "select first_name, last_name, birth_date from patients.patients \
         where medical_record_number = 'MRN-777777'",
    )
    .fetch_one(&db)
    .await
    .unwrap();
    let wanted = [
        json!({"medical_record_number": "MRN-777777"}),
        json!({"last_name": last, "first_name": first, "birth_date": born}),
    ];
    for body in wanted {
        let started = std::time::Instant::now();
        let (status, found) = search(&db, Role::Nurse, "/patients/search", body).await;
        let took = started.elapsed();
        assert_eq!(status, StatusCode::OK);
        let items = found["items"].as_array().unwrap();
        assert!(
            items
                .iter()
                .any(|item| item["medical_record_number"] == "MRN-777777")
        );
        assert!(took < std::time::Duration::from_millis(50), "took {took:?}");
    }
}

#[sqlx::test(migrations = false)]
async fn a_change_raises_the_version_and_names_only_the_fields(db: PgPool) {
    migrated(&db).await;
    let patient = registered(&db).await;
    let (status, changed) = call(
        &db,
        Role::Doctor,
        Method::PATCH,
        &path(&patient, ""),
        json!({"version": 1, "phone": " 555-0100 ", "first_name": "Amara"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(changed["version"], 2);
    assert_eq!(changed["phone"], "555-0100");
    let id: Uuid = patient["id"].as_str().unwrap().parse().unwrap();
    let fields: Vec<String> =
        sqlx::query_scalar("select unnest(fields) from audit.entries where action = 'changed'")
            .fetch_all(&db)
            .await
            .unwrap();
    assert_eq!(fields, ["phone"]);
    let kinds: Vec<String> =
        sqlx::query_scalar("select kind from platform.events where subject = $1 order by id")
            .bind(id)
            .fetch_all(&db)
            .await
            .unwrap();
    assert_eq!(kinds, ["patient.created", "patient.changed"]);
    let (status, cleared) = call(
        &db,
        Role::Doctor,
        Method::PATCH,
        &path(&patient, ""),
        json!({"version": 2, "phone": null}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(cleared["phone"], Value::Null);
}

#[sqlx::test(migrations = false)]
async fn an_outdated_save_returns_409_and_changes_nothing(db: PgPool) {
    migrated(&db).await;
    let patient = registered(&db).await;
    let url = path(&patient, "");
    let change = |version: i64| json!({"version": version, "phone": "555-0100"});
    assert_eq!(
        call(&db, Role::Nurse, Method::PATCH, &url, change(1))
            .await
            .0,
        StatusCode::OK
    );
    let (status, error) = call(&db, Role::Nurse, Method::PATCH, &url, change(1)).await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(error["code"], "outdated_version");
    let (status, error) = call(
        &db,
        Role::Nurse,
        Method::POST,
        &path(&patient, "/archive"),
        json!({"version": 1}),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(error["code"], "outdated_version");
}

#[sqlx::test(migrations = false)]
async fn a_change_with_nothing_new_saves_nothing(db: PgPool) {
    migrated(&db).await;
    let patient = registered(&db).await;
    let (status, same) = call(
        &db,
        Role::Nurse,
        Method::PATCH,
        &path(&patient, ""),
        json!({"version": 1, "last_name": " Testwell "}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(same["version"], 1);
    let changed: i64 =
        sqlx::query_scalar("select count(*) from audit.entries where action = 'changed'")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(changed, 0);
}

#[sqlx::test(migrations = false)]
async fn a_bad_change_is_refused_without_its_values(db: PgPool) {
    migrated(&db).await;
    let patient = registered(&db).await;
    let url = path(&patient, "");
    let (status, error) = call(
        &db,
        Role::Nurse,
        Method::PATCH,
        &url,
        json!({"version": 1, "first_name": "  ", "email": "no at sign"}),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(!error.to_string().contains("no at sign"));
    let (status, error) = call(
        &db,
        Role::Nurse,
        Method::PATCH,
        &url,
        json!({"version": 1, "first_name": null, "sex": "Zed"}),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(!error.to_string().contains("Zed"));
    let (status, _) = call(&db, Role::Nurse, Method::PATCH, &url, json!({"phone": "1"})).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
}

#[sqlx::test(migrations = false)]
async fn an_archived_patient_is_kept_hidden_and_cannot_change(db: PgPool) {
    migrated(&db).await;
    let patient = registered(&db).await;
    let (status, archived) = call(
        &db,
        Role::Nurse,
        Method::POST,
        &path(&patient, "/archive"),
        json!({"version": 1}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(archived["archived"], true);
    assert_eq!(archived["version"], 2);
    let (status, error) = call(
        &db,
        Role::Nurse,
        Method::PATCH,
        &path(&patient, ""),
        json!({"version": 2, "phone": "1"}),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(error["code"], "patient_archived");
    let (status, error) = call(
        &db,
        Role::Nurse,
        Method::POST,
        &path(&patient, "/archive"),
        json!({"version": 2}),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(error["code"], "patient_archived");
    let (_, found) = call(
        &db,
        Role::Nurse,
        Method::POST,
        "/patients/search",
        json!({"last_name": "Test"}),
    )
    .await;
    assert_eq!(found["items"].as_array().unwrap().len(), 0);
    assert_eq!(
        call(
            &db,
            Role::Nurse,
            Method::GET,
            &path(&patient, ""),
            json!(null)
        )
        .await
        .0,
        StatusCode::OK
    );
    let archived_entries: i64 =
        sqlx::query_scalar("select count(*) from audit.entries where action = 'archived'")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(archived_entries, 1);
}

#[sqlx::test(migrations = false)]
async fn changing_and_archiving_are_for_nurses_doctors_and_admins(db: PgPool) {
    migrated(&db).await;
    let patient = registered(&db).await;
    for role in [Role::Manager, Role::Analyst, Role::Viewer, Role::Patient] {
        let change = call(
            &db,
            role,
            Method::PATCH,
            &path(&patient, ""),
            json!({"version": 1}),
        )
        .await;
        let archive = call(
            &db,
            role,
            Method::POST,
            &path(&patient, "/archive"),
            json!({"version": 1}),
        )
        .await;
        assert_eq!(change.0, StatusCode::FORBIDDEN);
        assert_eq!(archive.0, StatusCode::FORBIDDEN);
    }
}

#[sqlx::test(migrations = false)]
async fn a_taken_record_number_cannot_be_moved_onto_another_patient(db: PgPool) {
    migrated(&db).await;
    let mut first = amara();
    first["medical_record_number"] = json!("MRN-0001");
    register(&db, first).await;
    let (_, other) = register(&db, json!({"first_name": "Bo", "last_name": "Other", "birth_date": "1990-01-01", "sex": "male"})).await;
    let (status, error) = call(
        &db,
        Role::Nurse,
        Method::PATCH,
        &path(&other, ""),
        json!({"version": 1, "medical_record_number": "MRN-0001"}),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(error["fields"][0]["field"], "medical_record_number");
}
