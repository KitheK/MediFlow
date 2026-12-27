use std::{collections::BTreeSet, fs, path::Path};

use axum::{
    Router,
    body::Body,
    http::{Request, StatusCode},
};
use core_service::{MODULES, migrate, router};
use sqlx::PgPool;
use tower::ServiceExt;

async fn status(router: Router, address: &str) -> StatusCode {
    let request = Request::get(address).body(Body::empty()).unwrap();
    router.oneshot(request).await.unwrap().status()
}

#[test]
fn every_crate_with_tables_is_a_module() {
    let crates = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../crates");
    let with_tables: BTreeSet<String> = fs::read_dir(crates)
        .unwrap()
        .map(|folder| folder.unwrap())
        .filter(|folder| folder.path().join("sqlx.toml").exists())
        .map(|folder| folder.file_name().into_string().unwrap())
        .filter(|name| name != "platform")
        .collect();
    let listed: BTreeSet<String> = MODULES.iter().map(|module| module.name.into()).collect();
    assert_eq!(with_tables, listed);
}

#[test]
fn the_modules_others_point_at_come_first() {
    let first: Vec<_> = MODULES.iter().map(|module| module.name).take(3).collect();
    assert_eq!(first, ["audit", "patients", "resources"]);
}

#[sqlx::test(migrations = false)]
async fn every_module_answers_the_same_through_core(db: PgPool) {
    migrate(&db).await.unwrap();
    let app = platform::testing::app(db).await;
    for module in MODULES {
        let address = format!("/{}", module.name);
        let alone = access::protect((module.router)(), app.clone());
        assert_eq!(
            status(router(app.clone()), &address).await,
            status(alone, &address).await,
            "{address}"
        );
    }
}

#[sqlx::test(migrations = false)]
async fn an_unknown_address_answers_404(db: PgPool) {
    let app = platform::testing::app(db).await;
    assert_eq!(status(router(app), "/nowhere").await, StatusCode::NOT_FOUND);
}

#[sqlx::test(migrations = false)]
async fn every_module_gets_its_own_schema(db: PgPool) {
    migrate(&db).await.unwrap();
    let mut expected: Vec<_> = MODULES.iter().map(|module| module.name).collect();
    expected.push("platform");
    expected.sort();
    assert_eq!(platform::testing::schemas(&db).await, expected);
}

#[sqlx::test(migrations = false)]
async fn two_copies_of_core_can_start_at_once_and_again(db: PgPool) {
    let (one, two) = tokio::join!(migrate(&db), migrate(&db));
    one.unwrap();
    two.unwrap();
    migrate(&db).await.unwrap();
}

#[sqlx::test(migrations = false)]
async fn the_other_modules_migrate_in_any_order(db: PgPool) {
    platform::MIGRATOR.run(&db).await.unwrap();
    let (first, others) = MODULES.split_at(3);
    for module in first.iter().chain(others.iter().rev()) {
        module.migrator.run(&db).await.unwrap();
    }
}
