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
    let request = Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let routes = patients::router().layer(Extension(Actor {
        person: Uuid::now_v7(),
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

async fn patient(db: &PgPool, last: &str) -> Value {
    let body = json!({"first_name": "Amara", "last_name": last, "birth_date": "1985-03-14", "sex": "female", "address": "12 Example Road"});
    let (status, patient) = nurse(db, Method::POST, "/patients", body).await;
    assert_eq!(status, StatusCode::CREATED);
    patient
}

fn contacts(patient: &Value) -> String {
    format!("/patients/{}/contacts", patient["id"].as_str().unwrap())
}

fn kofi() -> Value {
    json!({"name": "Kofi Testwell", "relationship": "spouse", "phone": "+000 555 0102", "emergency": true})
}

async fn entries(db: &PgPool, part: &str) -> Vec<(String, Vec<String>)> {
    sqlx::query_as("select action, fields from audit.entries where part = $1 order by position")
        .bind(part)
        .fetch_all(db)
        .await
        .unwrap()
}

#[sqlx::test(migrations = false)]
async fn contacts_are_added_listed_changed_and_removed(db: PgPool) {
    let amara = patient(&db, "Testwell").await;
    let base = contacts(&amara);
    let (status, kofi) = nurse(&db, Method::POST, &base, kofi()).await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(
        (kofi["version"].clone(), kofi["emergency"].clone()),
        (json!(1), json!(true))
    );
    let (status, list) = nurse(&db, Method::GET, &base, json!(null)).await;
    assert_eq!(
        (status, list["items"].as_array().unwrap().len()),
        (StatusCode::OK, 1)
    );
    let one = format!("{base}/{}", kofi["id"].as_str().unwrap());
    let (status, changed) = nurse(
        &db,
        Method::PATCH,
        &one,
        json!({"version": 1, "phone": null, "relationship": "partner"}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        (changed["version"].clone(), changed["phone"].clone()),
        (json!(2), Value::Null)
    );
    assert_eq!(
        entries(&db, "contact_changed").await,
        [(
            "changed".into(),
            vec!["relationship".into(), "phone".into()]
        )]
    );
    let (status, _) = nurse(
        &db,
        Method::PATCH,
        &one,
        json!({"version": 2, "phone": null}),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(entries(&db, "contact_changed").await.len(), 1);
    let (status, _) = nurse(
        &db,
        Method::DELETE,
        &format!("{one}?version=2"),
        json!(null),
    )
    .await;
    assert_eq!(status, StatusCode::NO_CONTENT);
    let (_, list) = nurse(&db, Method::GET, &base, json!(null)).await;
    assert!(list["items"].as_array().unwrap().is_empty());
    assert_eq!(entries(&db, "contact_added").await.len(), 1);
    assert_eq!(entries(&db, "contact_removed").await.len(), 1);
    assert_eq!(entries(&db, "contacts").await.len(), 2);
}

#[sqlx::test(migrations = false)]
async fn an_outdated_contact_save_or_removal_returns_409(db: PgPool) {
    let amara = patient(&db, "Testwell").await;
    let base = contacts(&amara);
    let (_, kofi) = nurse(&db, Method::POST, &base, kofi()).await;
    let one = format!("{base}/{}", kofi["id"].as_str().unwrap());
    nurse(
        &db,
        Method::PATCH,
        &one,
        json!({"version": 1, "emergency": false}),
    )
    .await;
    let (status, body) = nurse(
        &db,
        Method::PATCH,
        &one,
        json!({"version": 1, "name": "Other"}),
    )
    .await;
    assert_eq!(
        (status, body["code"].clone()),
        (StatusCode::CONFLICT, json!("outdated_version"))
    );
    let (status, _) = nurse(
        &db,
        Method::DELETE,
        &format!("{one}?version=1"),
        json!(null),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);
    let (status, _) = nurse(&db, Method::DELETE, &one, json!(null)).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    let (_, list) = nurse(&db, Method::GET, &base, json!(null)).await;
    assert_eq!(list["items"][0]["name"], "Kofi Testwell");
}

#[sqlx::test(migrations = false)]
async fn an_archived_patient_keeps_its_contacts_unchanged(db: PgPool) {
    let amara = patient(&db, "Testwell").await;
    let base = contacts(&amara);
    let (_, kofi) = nurse(&db, Method::POST, &base, kofi()).await;
    let one = format!("{base}/{}", kofi["id"].as_str().unwrap());
    let archive = format!("/patients/{}/archive", amara["id"].as_str().unwrap());
    nurse(&db, Method::POST, &archive, json!({"version": 1})).await;
    for (method, path, body) in [
        (
            Method::POST,
            base.clone(),
            json!({"name": "New", "relationship": "friend"}),
        ),
        (
            Method::PATCH,
            one.clone(),
            json!({"version": 1, "name": "Other"}),
        ),
        (Method::DELETE, format!("{one}?version=1"), json!(null)),
    ] {
        let (status, body) = nurse(&db, method, &path, body).await;
        assert_eq!(
            (status, body["code"].clone()),
            (StatusCode::CONFLICT, json!("patient_archived"))
        );
    }
    let (_, list) = nurse(&db, Method::GET, &base, json!(null)).await;
    assert_eq!(list["items"].as_array().unwrap().len(), 1);
}

#[sqlx::test(migrations = false)]
async fn bad_contacts_unknown_patients_and_other_roles_are_refused(db: PgPool) {
    let amara = patient(&db, "Testwell").await;
    let base = contacts(&amara);
    let (status, body) = nurse(
        &db,
        Method::POST,
        &base,
        json!({"name": "  ", "relationship": "x", "email": "nope"}),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        body["fields"],
        json!([{"field": "name", "code": "required"}, {"field": "email", "code": "invalid"}])
    );
    let (status, _) = nurse(
        &db,
        Method::POST,
        &base,
        json!({"name": "A", "relationship": "x", "surprise": 1}),
    )
    .await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    let missing = format!("/patients/{}/contacts", Uuid::now_v7());
    assert_eq!(
        nurse(&db, Method::GET, &missing, json!(null)).await.0,
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        nurse(&db, Method::POST, &missing, kofi()).await.0,
        StatusCode::NOT_FOUND
    );
    let one = format!("{base}/{}", Uuid::now_v7());
    assert_eq!(
        nurse(&db, Method::PATCH, &one, json!({"version": 1}))
            .await
            .0,
        StatusCode::NOT_FOUND
    );
    for role in [Role::Viewer, Role::Manager, Role::Patient] {
        let (status, _) = send(&db, role, Method::GET, &base, json!(null)).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
    }
}
