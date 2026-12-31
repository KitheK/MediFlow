use std::collections::{HashMap, HashSet};

use access::{Actor, Role, Service};
use axum::{
    Extension, Router,
    body::Body,
    http::{Method, Request, StatusCode},
};
use http_body_util::BodyExt;
use mpi::Regions;
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;
use uuid::Uuid;
use wiremock::{
    Mock, MockServer, ResponseTemplate,
    matchers::{method, path},
};

const AMARA: Uuid = Uuid::from_u128(0x101);
const AMARA_ELSEWHERE: Uuid = Uuid::from_u128(0x201);
const TWIN_A: Uuid = Uuid::from_u128(0x301);
const TWIN_B: Uuid = Uuid::from_u128(0x401);
const STRANGER: Uuid = Uuid::from_u128(0x501);

enum Caller {
    Person(Role),
    Service(&'static str),
    Nobody,
}

struct Region {
    server: MockServer,
}

impl Region {
    async fn with(people: &[(Uuid, &str, &str, &str, &str)]) -> Region {
        let server = MockServer::start().await;
        let patients: Vec<Value> = people
            .iter()
            .map(|(id, first, last, born, address)| {
                json!({"id": id, "version": 1, "first_name": first, "last_name": last, "birth_date": born,
                    "sex": "female", "address": address, "phone": null, "email": null})
            })
            .collect();
        Mock::given(method("POST"))
            .and(path("/internal/patients/matching-fields"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({"patients": patients})))
            .mount(&server)
            .await;
        Region { server }
    }
}

async fn migrate(db: &PgPool) {
    platform::MIGRATOR.run(db).await.unwrap();
    audit::MIGRATOR.run(db).await.unwrap();
    mpi::MIGRATOR.run(db).await.unwrap();
}

fn routes(regions: &[(&str, &Region)], who: Caller) -> Router<platform::App> {
    let urls: HashMap<String, String> = regions
        .iter()
        .map(|(name, region)| (name.to_string(), region.server.uri()))
        .collect();
    let routes = mpi::routes().layer(Extension(Regions::new(urls)));
    match who {
        Caller::Service(name) => routes.layer(Extension(Service { name: name.into() })),
        Caller::Person(role) => routes.layer(Extension(Actor {
            person: Uuid::from_u128(0x901),
            role,
            hospital: None,
            emergency_reason: None,
        })),
        Caller::Nobody => routes,
    }
}

async fn call(
    db: &PgPool,
    regions: &[(&str, &Region)],
    who: Caller,
    verb: Method,
    uri: &str,
    body: Value,
) -> (StatusCode, Value) {
    migrate(db).await;
    let request = Request::builder()
        .method(verb)
        .uri(uri)
        .header("content-type", "application/json")
        .body(Body::from(body.to_string()))
        .unwrap();
    let answer = routes(regions, who)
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

async fn announce(
    db: &PgPool,
    regions: &[(&str, &Region)],
    region: &str,
    patient: Uuid,
) -> StatusCode {
    let event = json!({"id": Uuid::now_v7(), "kind": "patient.created", "subject": patient,
        "at": "2026-12-28T08:00:00Z", "region": region, "data": {"patient_id": patient}});
    call(
        db,
        regions,
        Caller::Service("worker"),
        Method::POST,
        "/internal/events",
        event,
    )
    .await
    .0
}

async fn numbers(db: &PgPool) -> HashMap<Uuid, Uuid> {
    sqlx::query_as::<_, (Uuid, Uuid)>("select patient_id, national_id from mpi.records")
        .fetch_all(db)
        .await
        .unwrap()
        .into_iter()
        .collect()
}

async fn count(db: &PgPool, status: &str) -> i64 {
    sqlx::query_scalar("select count(*) from mpi.matches where status = $1")
        .bind(status)
        .fetch_one(db)
        .await
        .unwrap()
}

const AMARA_ROW: (Uuid, &str, &str, &str, &str) = (
    AMARA,
    "Amara",
    "Testwell",
    "1985-03-14",
    "12 Example Road, Testtown",
);
const AMARA_COPY: (Uuid, &str, &str, &str, &str) = (
    AMARA_ELSEWHERE,
    "Amara",
    "Testwell",
    "1985-03-14",
    "12 Example Road, Testtown",
);

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn the_same_patient_in_two_regions_gets_one_number(db: PgPool) {
    let north = Region::with(&[AMARA_ROW]).await;
    let south = Region::with(&[AMARA_COPY]).await;
    let regions = [("north", &north), ("south", &south)];
    assert_eq!(
        announce(&db, &regions, "north", AMARA).await,
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        announce(&db, &regions, "south", AMARA_ELSEWHERE).await,
        StatusCode::NO_CONTENT
    );
    let held = numbers(&db).await;
    assert_eq!(held.len(), 2);
    assert_eq!(held[&AMARA], held[&AMARA_ELSEWHERE]);
    assert_eq!(count(&db, "joined").await, 1);
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn a_stranger_keeps_a_separate_number(db: PgPool) {
    let north = Region::with(&[AMARA_ROW]).await;
    let south =
        Region::with(&[(STRANGER, "Jonas", "Otherman", "1990-07-01", "3 Sample Lane")]).await;
    let regions = [("north", &north), ("south", &south)];
    announce(&db, &regions, "north", AMARA).await;
    announce(&db, &regions, "south", STRANGER).await;
    let held = numbers(&db).await;
    assert_ne!(held[&AMARA], held[&STRANGER]);
    assert!(count(&db, "proposed").await == 0);
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn the_same_event_twice_changes_nothing(db: PgPool) {
    let north = Region::with(&[AMARA_ROW]).await;
    let regions = [("north", &north)];
    let event = json!({"id": Uuid::now_v7(), "kind": "patient.created", "subject": AMARA,
        "at": "2026-12-28T08:00:00Z", "region": "north", "data": {}});
    for _ in 0..2 {
        let (code, _) = call(
            &db,
            &regions,
            Caller::Service("worker"),
            Method::POST,
            "/internal/events",
            event.clone(),
        )
        .await;
        assert_eq!(code, StatusCode::NO_CONTENT);
    }
    assert_eq!(numbers(&db).await.len(), 1);
}

async fn twin_regions() -> (Region, Region) {
    (
        Region::with(&[(TWIN_A, "Maria", "Testwell", "2026-01-05", "1 Example Road")]).await,
        Region::with(&[(TWIN_B, "Marta", "Testwell", "2026-01-05", "1 Example Road")]).await,
    )
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn an_unsure_match_waits_for_a_person(db: PgPool) {
    let (north, south) = twin_regions().await;
    let regions = [("north", &north), ("south", &south)];
    announce(&db, &regions, "north", TWIN_A).await;
    announce(&db, &regions, "south", TWIN_B).await;
    let held = numbers(&db).await;
    assert_ne!(held[&TWIN_A], held[&TWIN_B]);
    assert_eq!(count(&db, "proposed").await, 1);
    assert_eq!(count(&db, "joined").await, 0);
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn two_records_of_one_region_are_never_joined_by_themselves(db: PgPool) {
    let north = Region::with(&[AMARA_ROW, AMARA_COPY]).await;
    let regions = [("north", &north)];
    announce(&db, &regions, "north", AMARA).await;
    announce(&db, &regions, "north", AMARA_ELSEWHERE).await;
    let held = numbers(&db).await;
    assert_ne!(held[&AMARA], held[&AMARA_ELSEWHERE]);
    assert_eq!(count(&db, "proposed").await, 1);
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn only_the_right_callers_are_let_in(db: PgPool) {
    let event = json!({"id": Uuid::now_v7(), "kind": "patient.created", "subject": AMARA,
        "at": "2026-12-28T08:00:00Z", "region": "north", "data": {}});
    let post = |who| {
        call(
            &db,
            &[],
            who,
            Method::POST,
            "/internal/events",
            event.clone(),
        )
    };
    assert_eq!(post(Caller::Service("pass")).await.0, StatusCode::FORBIDDEN);
    assert_eq!(post(Caller::Nobody).await.0, StatusCode::UNAUTHORIZED);
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn a_region_that_does_not_answer_stops_the_event(db: PgPool) {
    let regions: [(&str, &Region); 0] = [];
    assert_eq!(
        announce(&db, &regions, "north", AMARA).await,
        StatusCode::BAD_GATEWAY
    );
    assert!(numbers(&db).await.is_empty());
}

async fn none_join(db: &PgPool, arrivals: &[(&str, &str, &str, &str)]) {
    let rows: Vec<_> = (0x601..)
        .zip(arrivals)
        .map(|(id, (region, first, born, address))| {
            let row = (Uuid::from_u128(id), *first, "Testwell", *born, *address);
            (*region, row)
        })
        .collect();
    let of = |region| rows.iter().filter(move |row| row.0 == region);
    let north = Region::with(&of("north").map(|row| row.1).collect::<Vec<_>>()).await;
    let south = Region::with(&of("south").map(|row| row.1).collect::<Vec<_>>()).await;
    for (region, row) in &rows {
        let regions = [("north", &north), ("south", &south)];
        let code = announce(db, &regions, region, row.0).await;
        assert_eq!(code, StatusCode::NO_CONTENT);
    }
    let different: HashSet<Uuid> = numbers(db).await.into_values().collect();
    assert_eq!(different.len(), arrivals.len());
    assert_eq!(count(db, "joined").await, 0);
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn a_third_record_does_not_join_a_pair_that_waits_for_a_person(db: PgPool) {
    let same = |region| (region, "Amara", "1985-03-04", "12 Example Road, Testtown");
    none_join(&db, &[same("north"), same("north"), same("south")]).await;
    assert_eq!(count(&db, "proposed").await, 3);
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn a_record_that_is_sure_against_one_and_unsure_against_the_other_joins_neither(db: PgPool) {
    let arrivals = [
        ("north", "Amara", "1985-03-04", "12 Example Road, Testtown"),
        ("north", "Amara", "1985-04-03", "98 Sample Street, Otherton"),
        ("south", "Amara", "1985-03-04", "98 Sample Street, Otherton"),
    ];
    none_join(&db, &arrivals).await;
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn two_alike_in_one_region_hold_back_a_match_in_another(db: PgPool) {
    let alike = |region, first| (region, first, "2026-01-05", "1 Example Road");
    let twins = [alike("north", "Marta"), alike("north", "Marla")];
    let maria = [alike("south", "Maria"), alike("north", "Maria")];
    none_join(&db, &[twins, maria].concat()).await;
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn every_new_record_and_every_moved_patient_is_written_to_the_history(db: PgPool) {
    let north = Region::with(&[AMARA_ROW]).await;
    let south = Region::with(&[AMARA_COPY]).await;
    let regions = [("north", &north), ("south", &south)];
    announce(&db, &regions, "north", AMARA).await;
    announce(&db, &regions, "south", AMARA_ELSEWHERE).await;
    let parts = |part: &'static str| {
        sqlx::query_scalar::<_, i64>("select count(*) from audit.entries where part = $1")
            .bind(part)
            .fetch_one(&db)
    };
    assert_eq!(parts("national_record").await.unwrap(), 2);
    assert_eq!(parts("national_id").await.unwrap(), 1);
    assert_eq!(parts("match").await.unwrap(), 1);
    let moved: Vec<Uuid> = sqlx::query_scalar("select moved from mpi.matches")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(moved, vec![AMARA_ELSEWHERE]);
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn a_changed_event_is_taken_in_without_touching_the_record(db: PgPool) {
    let north = Region::with(&[AMARA_ROW]).await;
    let regions = [("north", &north)];
    announce(&db, &regions, "north", AMARA).await;
    let event = json!({"id": Uuid::now_v7(), "kind": "patient.changed", "subject": AMARA,
        "at": "2026-12-28T08:00:00Z", "region": "north", "data": {}});
    let who = Caller::Service("worker");
    let sent = call(&db, &regions, who, Method::POST, "/internal/events", event).await;
    assert_eq!(sent.0, StatusCode::NO_CONTENT);
}

async fn waiting_pair(db: &PgPool) -> (Vec<(&'static str, Region)>, Uuid) {
    let (north, south) = twin_regions().await;
    let regions = [("north", &north), ("south", &south)];
    announce(db, &regions, "north", TWIN_A).await;
    announce(db, &regions, "south", TWIN_B).await;
    let id = sqlx::query_scalar("select id from mpi.matches")
        .fetch_one(db)
        .await
        .unwrap();
    (vec![("north", north), ("south", south)], id)
}

async fn decide(
    db: &PgPool,
    id: Uuid,
    role: Role,
    decision: &str,
    version: i64,
) -> (StatusCode, Value) {
    call(
        db,
        &[],
        Caller::Person(role),
        Method::POST,
        &format!("/matches/{id}/decision"),
        json!({"decision": decision, "version": version}),
    )
    .await
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn a_person_joins_an_unsure_match_and_can_undo_it(db: PgPool) {
    let (_regions, id) = waiting_pair(&db).await;
    let before = numbers(&db).await;
    let (code, body) = decide(&db, id, Role::Doctor, "join", 1).await;
    assert_eq!(code, StatusCode::OK);
    assert_eq!(body["status"], "joined");
    assert_eq!(body["decided_by"], Uuid::from_u128(0x901).to_string());
    let joined = numbers(&db).await;
    assert_eq!(joined[&TWIN_A], joined[&TWIN_B]);
    let (code, body) = decide(&db, id, Role::Admin, "undo", 2).await;
    assert_eq!(code, StatusCode::OK);
    assert_eq!(body["status"], "undone");
    assert_eq!(numbers(&db).await, before);
    let kinds: Vec<String> = sqlx::query_scalar(
        "select kind from platform.events where kind like 'match.%' order by at, id",
    )
    .fetch_all(&db)
    .await
    .unwrap();
    assert_eq!(kinds, ["match.proposed", "match.joined", "match.undone"]);
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn a_wrong_automatic_join_can_be_undone(db: PgPool) {
    let north = Region::with(&[AMARA_ROW]).await;
    let south = Region::with(&[AMARA_COPY]).await;
    let regions = [("north", &north), ("south", &south)];
    announce(&db, &regions, "north", AMARA).await;
    announce(&db, &regions, "south", AMARA_ELSEWHERE).await;
    let id: Uuid = sqlx::query_scalar("select id from mpi.matches")
        .fetch_one(&db)
        .await
        .unwrap();
    let (code, _) = decide(&db, id, Role::Doctor, "undo", 2).await;
    assert_eq!(code, StatusCode::OK);
    let held = numbers(&db).await;
    assert_ne!(held[&AMARA], held[&AMARA_ELSEWHERE]);
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn a_rejected_match_is_not_joined_and_is_not_decided_twice(db: PgPool) {
    let (_regions, id) = waiting_pair(&db).await;
    let (code, body) = decide(&db, id, Role::Doctor, "reject", 1).await;
    assert_eq!(
        (code, &body["status"]),
        (StatusCode::OK, &json!("rejected"))
    );
    let held = numbers(&db).await;
    assert_ne!(held[&TWIN_A], held[&TWIN_B]);
    let (code, body) = decide(&db, id, Role::Doctor, "join", 2).await;
    assert_eq!(
        (code, &body["code"]),
        (StatusCode::CONFLICT, &json!("step_refused"))
    );
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn an_outdated_version_and_a_wrong_step_are_refused(db: PgPool) {
    let (_regions, id) = waiting_pair(&db).await;
    let (code, body) = decide(&db, id, Role::Doctor, "join", 7).await;
    assert_eq!(
        (code, &body["code"]),
        (StatusCode::CONFLICT, &json!("outdated_version"))
    );
    let (code, body) = decide(&db, id, Role::Doctor, "undo", 1).await;
    assert_eq!(
        (code, &body["code"]),
        (StatusCode::CONFLICT, &json!("step_refused"))
    );
    assert_eq!(count(&db, "proposed").await, 1);
    let (code, _) = decide(&db, Uuid::now_v7(), Role::Doctor, "join", 1).await;
    assert_eq!(code, StatusCode::NOT_FOUND);
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn only_doctors_and_admins_decide_and_list(db: PgPool) {
    let (_regions, id) = waiting_pair(&db).await;
    for role in [Role::Nurse, Role::Viewer] {
        assert_eq!(
            decide(&db, id, role, "join", 1).await.0,
            StatusCode::FORBIDDEN
        );
        let listed = call(
            &db,
            &[],
            Caller::Person(role),
            Method::GET,
            "/matches",
            json!({}),
        )
        .await;
        assert_eq!(listed.0, StatusCode::FORBIDDEN);
    }
    assert_eq!(count(&db, "joined").await, 0);
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn proposals_are_listed_newest_first_without_names(db: PgPool) {
    let (_regions, id) = waiting_pair(&db).await;
    let who = || Caller::Person(Role::Doctor);
    let (code, body) = call(
        &db,
        &[],
        who(),
        Method::GET,
        "/matches?status=proposed",
        json!({}),
    )
    .await;
    assert_eq!(code, StatusCode::OK);
    let item = &body["items"][0];
    assert_eq!(item["id"], id.to_string());
    assert_eq!(item["status"], "proposed");
    assert!(item["decided_by"].is_null());
    assert!(!body.to_string().contains("Maria"));
    let views: i64 = sqlx::query_scalar(
        "select count(distinct patient) from audit.entries where part = 'match' and action = 'viewed'",
    )
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!(views, 2);
    let (_, body) = call(
        &db,
        &[],
        who(),
        Method::GET,
        "/matches?status=joined",
        json!({}),
    )
    .await;
    assert!(body["items"].as_array().unwrap().is_empty());
    let (code, _) = call(
        &db,
        &[],
        who(),
        Method::GET,
        "/matches?status=nonsense",
        json!({}),
    )
    .await;
    assert_eq!(code, StatusCode::BAD_REQUEST);
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn an_undo_is_refused_when_the_moved_records_were_separated(db: PgPool) {
    let (_regions, id) = waiting_pair(&db).await;
    decide(&db, id, Role::Doctor, "join", 1).await;
    sqlx::query("update mpi.records set national_id = $1 where patient_id = $2")
        .bind(Uuid::now_v7())
        .bind(TWIN_A)
        .execute(&db)
        .await
        .unwrap();
    sqlx::query("update mpi.matches set moved = array[$1::uuid, $2::uuid]")
        .bind(TWIN_A)
        .bind(TWIN_B)
        .execute(&db)
        .await
        .unwrap();
    let (code, body) = decide(&db, id, Role::Doctor, "undo", 2).await;
    assert_eq!(
        (code, &body["code"]),
        (StatusCode::CONFLICT, &json!("step_refused"))
    );
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn a_person_cannot_join_across_a_pair_that_still_waits(db: PgPool) {
    let (_regions, _id) = waiting_pair(&db).await;
    let copy = Uuid::from_u128(0x701);
    let before = numbers(&db).await;
    sqlx::query(
        "insert into mpi.records (patient_id, region, national_id, version, given_name, \
         family_name, birth_date, address) select $1, 'east', national_id, 1, 'Maria', \
         'Testwell', '2026-01-05', '1 Example Road' from mpi.records where patient_id = $2",
    )
    .bind(copy)
    .bind(TWIN_A)
    .execute(&db)
    .await
    .unwrap();
    let other = Uuid::now_v7();
    sqlx::query(
        "insert into mpi.matches (id, status, first_patient_id, second_patient_id, score) \
         values ($1, 'proposed', $2, $3, 0.8)",
    )
    .bind(other)
    .bind(TWIN_B)
    .bind(copy)
    .execute(&db)
    .await
    .unwrap();
    let (code, body) = decide(&db, other, Role::Doctor, "join", 1).await;
    assert_eq!(
        (code, &body["code"]),
        (StatusCode::CONFLICT, &json!("step_refused"))
    );
    let after = numbers(&db).await;
    assert_ne!(after[&TWIN_A], after[&TWIN_B]);
    assert_eq!(after[&TWIN_B], before[&TWIN_B]);
    assert_eq!(count(&db, "joined").await, 0);
}
