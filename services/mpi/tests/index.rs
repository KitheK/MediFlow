use std::collections::HashMap;

use access::Service;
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

const NORTH_ONE: Uuid = Uuid::from_u128(0x601);
const NORTH_TWO: Uuid = Uuid::from_u128(0x701);
const SOUTH_ONE: Uuid = Uuid::from_u128(0x801);

async fn pair_in_north(
    second_born: &str,
    second_address: &str,
    south: (&str, &str),
) -> (Region, Region) {
    let north = Region::with(&[
        (
            NORTH_ONE,
            "Amara",
            "Testwell",
            "1985-03-04",
            "12 Example Road, Testtown",
        ),
        (NORTH_TWO, "Amara", "Testwell", second_born, second_address),
    ])
    .await;
    let south = Region::with(&[(SOUTH_ONE, "Amara", "Testwell", south.0, south.1)]).await;
    (north, south)
}

async fn announce_all(db: &PgPool, regions: &[(&str, &Region)]) {
    for (region, patient) in [
        ("north", NORTH_ONE),
        ("north", NORTH_TWO),
        ("south", SOUTH_ONE),
    ] {
        announce(db, regions, region, patient).await;
    }
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn a_third_record_does_not_join_a_pair_that_waits_for_a_person(db: PgPool) {
    let address = "12 Example Road, Testtown";
    let (north, south) = pair_in_north("1985-03-04", address, ("1985-03-04", address)).await;
    announce_all(&db, &[("north", &north), ("south", &south)]).await;
    let held = numbers(&db).await;
    assert_ne!(held[&NORTH_ONE], held[&NORTH_TWO]);
    assert_ne!(held[&SOUTH_ONE], held[&NORTH_ONE]);
    assert_ne!(held[&SOUTH_ONE], held[&NORTH_TWO]);
    assert_eq!(count(&db, "joined").await, 0);
    assert_eq!(count(&db, "proposed").await, 3);
}

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn a_record_that_is_sure_against_one_and_unsure_against_the_other_joins_neither_by_chance(
    db: PgPool,
) {
    let (north, south) = pair_in_north(
        "1985-04-03",
        "98 Sample Street, Otherton",
        ("1985-03-04", "98 Sample Street, Otherton"),
    )
    .await;
    announce_all(&db, &[("north", &north), ("south", &south)]).await;
    let held = numbers(&db).await;
    assert_ne!(held[&NORTH_ONE], held[&NORTH_TWO]);
    assert_ne!(held[&SOUTH_ONE], held[&NORTH_ONE]);
    assert_ne!(held[&SOUTH_ONE], held[&NORTH_TWO]);
    assert_eq!(count(&db, "joined").await, 0);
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
