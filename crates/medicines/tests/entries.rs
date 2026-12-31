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

async fn send(
    db: &PgPool,
    role: Role,
    method: Method,
    path: &str,
    body: Value,
) -> (StatusCode, Value) {
    platform::MIGRATOR.run(db).await.unwrap();
    audit::MIGRATOR.run(db).await.unwrap();
    patients::MIGRATOR.run(db).await.unwrap();
    medicines::MIGRATOR.run(db).await.unwrap();
    let request = Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let routes = medicines::router().layer(Extension(Actor {
        person: Uuid::from_u128(7),
        role,
        hospital: Some(Uuid::from_u128(1)),
        emergency_reason: None,
    }));
    let answer = routes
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

async fn nurse(db: &PgPool, method: Method, path: &str, body: Value) -> (StatusCode, Value) {
    send(db, Role::Nurse, method, path, body).await
}

async fn patient(db: &PgPool) -> Uuid {
    platform::MIGRATOR.run(db).await.unwrap();
    patients::MIGRATOR.run(db).await.unwrap();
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

fn base(patient: Uuid, kind: &str) -> String {
    format!("/patients/{patient}/clinical/{kind}")
}

fn allergy(name: &str, code: &str) -> Value {
    let mut entry = json!({"code": {"system": "mediflow-sample", "value": code}, "name": name,
        "on_date": "2026-12-20", "source": {"type": "patient", "name": null}});
    if code != "NKA" {
        entry["severity"] = json!("severe");
    }
    entry
}

fn medicine(name: &str) -> Value {
    json!({"code": {"system": "mediflow-sample", "value": "MED-X"}, "name": name,
        "on_date": "2026-12-20", "source": {"type": "staff", "name": "Example Clinic"}, "dose": "as written by the prescriber"})
}

#[sqlx::test(migrations = false)]
async fn no_known_allergies_differs_from_not_asked_yet(db: PgPool) {
    let amara = patient(&db).await;
    let (status, empty) = nurse(&db, Method::GET, &base(amara, "allergy"), json!(null)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(empty["items"], json!([]));
    let (status, nka) = nurse(
        &db,
        Method::POST,
        &base(amara, "allergy"),
        json!({"code": {"system": "mediflow-sample", "value": "NKA"}, "name": "No known allergies",
            "on_date": "2026-12-20", "source": {"type": "staff", "name": null}}),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(nka["status"], "active");
    let (_, asked) = nurse(&db, Method::GET, &base(amara, "allergy"), json!(null)).await;
    assert_eq!(asked["items"].as_array().unwrap().len(), 1);
    assert_eq!(asked["items"][0]["code"]["value"], "NKA");
}

#[sqlx::test(migrations = false)]
async fn no_known_allergies_cannot_sit_beside_an_allergy(db: PgPool) {
    let amara = patient(&db).await;
    let url = base(amara, "allergy");
    nurse(&db, Method::POST, &url, allergy("Penicillin", "ALG-PEN")).await;
    let nka = json!({"code": {"system": "mediflow-sample", "value": "NKA"}, "name": "No known allergies",
        "on_date": "2026-12-20", "source": {"type": "staff", "name": null}});
    let (status, _) = nurse(&db, Method::POST, &url, nka.clone()).await;
    assert_eq!(status, StatusCode::CONFLICT);
    let wrong_name = json!({"code": {"system": "mediflow-sample", "value": "NKA"}, "name": "Penicillin",
        "on_date": "2026-12-20", "source": {"type": "staff", "name": null}});
    let (status, _) = nurse(&db, Method::POST, &url, wrong_name).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
}

#[sqlx::test(migrations = false)]
async fn fields_that_do_not_suit_the_kind_are_refused(db: PgPool) {
    let amara = patient(&db).await;
    let mut dosed = allergy("Penicillin", "ALG-PEN");
    dosed["dose"] = json!("two");
    let (status, _) = nurse(&db, Method::POST, &base(amara, "allergy"), dosed).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    let mut result = medicine("Example tablet");
    result["value"] = json!("4.1");
    let (status, _) = nurse(&db, Method::POST, &base(amara, "medicine"), result).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    let (status, _) = nurse(&db, Method::GET, &base(amara, "condition"), json!(null)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[sqlx::test(migrations = false)]
async fn roles_unknown_patients_and_archived_patients_are_handled(db: PgPool) {
    let amara = patient(&db).await;
    let (status, _) = send(
        &db,
        Role::Viewer,
        Method::GET,
        &base(amara, "allergy"),
        json!(null),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = nurse(
        &db,
        Method::GET,
        &base(Uuid::now_v7(), "allergy"),
        json!(null),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    sqlx::query("update patients.patients set archived = true where id = $1")
        .bind(amara)
        .execute(&db)
        .await
        .unwrap();
    let (status, _) = nurse(
        &db,
        Method::POST,
        &base(amara, "medicine"),
        medicine("Example tablet"),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
}

#[sqlx::test(migrations = false)]
async fn every_view_and_add_is_written_to_the_history(db: PgPool) {
    let amara = patient(&db).await;
    let url = base(amara, "medicine");
    nurse(&db, Method::POST, &url, medicine("Example tablet")).await;
    nurse(&db, Method::GET, &url, json!(null)).await;
    let actions: Vec<String> = sqlx::query_scalar(
        "select action from audit.entries where part = 'medicine' order by position",
    )
    .fetch_all(&db)
    .await
    .unwrap();
    assert_eq!(actions, ["created", "viewed"]);
}

#[sqlx::test(migrations = false)]
async fn pages_run_newest_first(db: PgPool) {
    let amara = patient(&db).await;
    let url = base(amara, "medicine");
    for name in ["One", "Two", "Three"] {
        nurse(&db, Method::POST, &url, medicine(name)).await;
    }
    let (_, first) = nurse(&db, Method::GET, &format!("{url}?limit=2"), json!(null)).await;
    assert_eq!(first["items"][0]["name"], "Three");
    let next = first["next"].as_str().unwrap();
    let (_, second) = nurse(
        &db,
        Method::GET,
        &format!("{url}?limit=2&after={next}"),
        json!(null),
    )
    .await;
    assert_eq!(second["items"][0]["name"], "One");
    assert_eq!(second["next"], Value::Null);
}

#[sqlx::test(migrations = false)]
async fn a_resolved_allergy_can_sit_beside_no_known_allergies(db: PgPool) {
    let amara = patient(&db).await;
    let url = base(amara, "allergy");
    let nka = json!({"code": {"system": "mediflow-sample", "value": "NKA"}, "name": "No known allergies",
        "on_date": "2026-12-20", "source": {"type": "staff", "name": null}});
    nurse(&db, Method::POST, &url, nka).await;
    let mut childhood = allergy("Penicillin", "ALG-PEN");
    childhood["status"] = json!("resolved");
    let (status, _) = nurse(&db, Method::POST, &url, childhood).await;
    assert_eq!(status, StatusCode::CREATED);
}

#[sqlx::test(migrations = false)]
async fn a_resolved_no_known_allergies_can_sit_beside_an_allergy(db: PgPool) {
    let amara = patient(&db).await;
    let url = base(amara, "allergy");
    nurse(&db, Method::POST, &url, allergy("Penicillin", "ALG-PEN")).await;
    let nka = json!({"code": {"system": "mediflow-sample", "value": "NKA"}, "name": "No known allergies",
        "on_date": "2026-12-20", "source": {"type": "staff", "name": null}, "status": "resolved"});
    let (status, _) = nurse(&db, Method::POST, &url, nka).await;
    assert_eq!(status, StatusCode::CREATED);
}

#[sqlx::test(migrations = false)]
async fn an_active_allergy_cannot_be_added_beside_no_known_allergies(db: PgPool) {
    let amara = patient(&db).await;
    let url = base(amara, "allergy");
    let nka = json!({"code": {"system": "mediflow-sample", "value": "NKA"}, "name": "No known allergies",
        "on_date": "2026-12-20", "source": {"type": "staff", "name": null}});
    nurse(&db, Method::POST, &url, nka).await;
    let (status, _) = nurse(&db, Method::POST, &url, allergy("Penicillin", "ALG-PEN")).await;
    assert_eq!(status, StatusCode::CONFLICT);
}

#[sqlx::test(migrations = false)]
async fn the_name_no_known_allergies_needs_the_code_nka(db: PgPool) {
    let amara = patient(&db).await;
    let (status, _) = nurse(
        &db,
        Method::POST,
        &base(amara, "allergy"),
        allergy("No known allergies", "nka"),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
}

#[sqlx::test(migrations = false)]
async fn a_refused_role_cannot_add(db: PgPool) {
    let amara = patient(&db).await;
    let (status, _) = send(
        &db,
        Role::Viewer,
        Method::POST,
        &base(amara, "allergy"),
        allergy("Penicillin", "ALG-PEN"),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
}

#[sqlx::test(migrations = false)]
async fn the_author_is_the_signed_in_person_and_cannot_be_sent(db: PgPool) {
    let amara = patient(&db).await;
    let url = base(amara, "medicine");
    let (status, saved) = nurse(&db, Method::POST, &url, medicine("Example tablet")).await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(saved["author_id"], json!(Uuid::from_u128(7)));
    let mut forged = medicine("Other tablet");
    forged["author_id"] = json!(Uuid::from_u128(9));
    let (status, _) = nurse(&db, Method::POST, &url, forged).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
}

#[sqlx::test(migrations = false)]
async fn no_known_allergies_carries_no_severity(db: PgPool) {
    let amara = patient(&db).await;
    let mut entry = allergy("No known allergies", "NKA");
    entry["severity"] = json!("severe");
    let (status, _) = nurse(&db, Method::POST, &base(amara, "allergy"), entry).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
}

#[sqlx::test(migrations = false)]
async fn an_entry_cannot_be_added_as_entered_in_error(db: PgPool) {
    let amara = patient(&db).await;
    let mut entry = medicine("Example tablet");
    entry["status"] = json!("entered_in_error");
    let (status, _) = nurse(&db, Method::POST, &base(amara, "medicine"), entry).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
}

async fn saved(db: &PgPool, patient: Uuid, kind: &str, entry: Value) -> Value {
    let (status, row) = nurse(db, Method::POST, &base(patient, kind), entry).await;
    assert_eq!(status, StatusCode::CREATED);
    row
}

fn at(patient: Uuid, kind: &str, row: &Value) -> String {
    format!("{}/{}", base(patient, kind), row["id"].as_str().unwrap())
}

#[sqlx::test(migrations = false)]
async fn an_entry_can_be_opened_with_its_version(db: PgPool) {
    let amara = patient(&db).await;
    let row = saved(&db, amara, "medicine", medicine("Example tablet")).await;
    let (status, one) = nurse(&db, Method::GET, &at(amara, "medicine", &row), json!(null)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(one["version"], json!(1));
    let (status, _) = nurse(&db, Method::GET, &at(amara, "allergy", &row), json!(null)).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[sqlx::test(migrations = false)]
async fn a_stopped_medicine_stays_in_the_history(db: PgPool) {
    let amara = patient(&db).await;
    let row = saved(&db, amara, "medicine", medicine("Example tablet")).await;
    let url = at(amara, "medicine", &row);
    let (status, stopped) = nurse(
        &db,
        Method::PATCH,
        &url,
        json!({"version": 1, "status": "resolved"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(stopped["status"], json!("resolved"));
    assert_eq!(stopped["version"], json!(2));
    let (_, list) = nurse(&db, Method::GET, &base(amara, "medicine"), json!(null)).await;
    assert_eq!(list["items"].as_array().unwrap().len(), 1);
}

#[sqlx::test(migrations = false)]
async fn a_correction_keeps_the_old_version(db: PgPool) {
    let amara = patient(&db).await;
    let row = saved(&db, amara, "medicine", medicine("Example tabet")).await;
    let url = at(amara, "medicine", &row);
    let (status, fixed) = nurse(
        &db,
        Method::PATCH,
        &url,
        json!({"version": 1, "name": "Example tablet", "dose": null}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(fixed["dose"], json!(null));
    let id: Uuid = row["id"].as_str().unwrap().parse().unwrap();
    let old: Value = sqlx::query_scalar(
        "select snapshot from medicines.entry_versions where entry_id = $1 and version = 1",
    )
    .bind(id)
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(old["name"], json!("Example tabet"));
    assert_eq!(old["dose"], json!("as written by the prescriber"));
    let count: i64 =
        sqlx::query_scalar("select count(*) from medicines.entry_versions where entry_id = $1")
            .bind(id)
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(count, 2);
}

#[sqlx::test(migrations = false)]
async fn an_outdated_save_answers_409_and_changes_nothing(db: PgPool) {
    let amara = patient(&db).await;
    let row = saved(&db, amara, "medicine", medicine("Example tablet")).await;
    let url = at(amara, "medicine", &row);
    nurse(
        &db,
        Method::PATCH,
        &url,
        json!({"version": 1, "notes": "first"}),
    )
    .await;
    let (status, body) = nurse(
        &db,
        Method::PATCH,
        &url,
        json!({"version": 1, "notes": "second"}),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], json!("outdated_version"));
    let (_, one) = nurse(&db, Method::GET, &url, json!(null)).await;
    assert_eq!(one["notes"], json!("first"));
}

#[sqlx::test(migrations = false)]
async fn nothing_is_saved_when_nothing_differs(db: PgPool) {
    let amara = patient(&db).await;
    let row = saved(&db, amara, "medicine", medicine("Example tablet")).await;
    let url = at(amara, "medicine", &row);
    let (status, same) = nurse(
        &db,
        Method::PATCH,
        &url,
        json!({"version": 1, "name": " Example tablet "}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(same["version"], json!(1));
    let actions: Vec<String> = sqlx::query_scalar(
        "select action from audit.entries where part = 'medicine' order by position",
    )
    .fetch_all(&db)
    .await
    .unwrap();
    assert_eq!(actions, ["created", "viewed"]);
}

#[sqlx::test(migrations = false)]
async fn a_withdrawn_entry_cannot_come_back(db: PgPool) {
    let amara = patient(&db).await;
    let row = saved(&db, amara, "allergy", allergy("Penicillin", "ALG-PEN")).await;
    let url = at(amara, "allergy", &row);
    let (status, _) = nurse(
        &db,
        Method::PATCH,
        &url,
        json!({"version": 1, "status": "entered_in_error"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let (status, body) = nurse(
        &db,
        Method::PATCH,
        &url,
        json!({"version": 2, "status": "active"}),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], json!("entry_withdrawn"));
    let (_, list) = nurse(&db, Method::GET, &base(amara, "allergy"), json!(null)).await;
    assert_eq!(list["items"].as_array().unwrap().len(), 1);
}

#[sqlx::test(migrations = false)]
async fn code_author_source_and_unsuitable_fields_cannot_change(db: PgPool) {
    let amara = patient(&db).await;
    let row = saved(&db, amara, "allergy", allergy("Penicillin", "ALG-PEN")).await;
    let url = at(amara, "allergy", &row);
    for bad in [
        json!({"version": 1, "code": {"system": "x", "value": "y"}}),
        json!({"version": 1, "author_id": Uuid::from_u128(9)}),
        json!({"version": 1, "source": {"type": "staff", "name": null}}),
        json!({"version": 1, "dose": "two"}),
        json!({"version": 1, "name": ""}),
        json!({"version": 1, "status": "bogus"}),
        json!({"version": 1, "name": "No known allergies"}),
    ] {
        let (status, _) = nurse(&db, Method::PATCH, &url, bad).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    }
}

#[sqlx::test(migrations = false)]
async fn a_resolved_allergy_cannot_return_beside_no_known_allergies(db: PgPool) {
    let amara = patient(&db).await;
    let row = saved(&db, amara, "allergy", allergy("Penicillin", "ALG-PEN")).await;
    let url = at(amara, "allergy", &row);
    nurse(
        &db,
        Method::PATCH,
        &url,
        json!({"version": 1, "status": "resolved"}),
    )
    .await;
    saved(&db, amara, "allergy", allergy("No known allergies", "NKA")).await;
    let (status, body) = nurse(
        &db,
        Method::PATCH,
        &url,
        json!({"version": 2, "status": "active"}),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], json!("allergy_list_contradicts"));
}

#[sqlx::test(migrations = false)]
async fn change_roles_and_archived_patients_are_handled(db: PgPool) {
    let amara = patient(&db).await;
    let row = saved(&db, amara, "medicine", medicine("Example tablet")).await;
    let url = at(amara, "medicine", &row);
    let (status, _) = send(
        &db,
        Role::Viewer,
        Method::PATCH,
        &url,
        json!({"version": 1, "notes": "x"}),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, _) = send(&db, Role::Viewer, Method::GET, &url, json!(null)).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    sqlx::query("update patients.patients set archived = true where id = $1")
        .bind(amara)
        .execute(&db)
        .await
        .unwrap();
    let (status, body) = nurse(
        &db,
        Method::PATCH,
        &url,
        json!({"version": 1, "notes": "x"}),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], json!("patient_archived"));
}

#[sqlx::test(migrations = false)]
async fn opening_and_changing_are_written_to_the_history(db: PgPool) {
    let amara = patient(&db).await;
    let row = saved(&db, amara, "medicine", medicine("Example tablet")).await;
    let url = at(amara, "medicine", &row);
    nurse(&db, Method::GET, &url, json!(null)).await;
    nurse(
        &db,
        Method::PATCH,
        &url,
        json!({"version": 1, "notes": "x"}),
    )
    .await;
    let id: Uuid = row["id"].as_str().unwrap().parse().unwrap();
    let words: Vec<String> =
        sqlx::query_scalar("select action from audit.entries where record = $1 order by position")
            .bind(id)
            .fetch_all(&db)
            .await
            .unwrap();
    assert_eq!(words, ["created", "viewed", "changed"]);
}
