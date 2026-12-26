use std::sync::atomic::{AtomicUsize, Ordering};

use axum::Router;
use core_service::{MODULES, Module};
use sqlx::PgPool;

static CALLS: AtomicUsize = AtomicUsize::new(0);

const FAILS: Module = Module {
    name: "fails",
    router: Router::new,
    migrator: &worker::MIGRATOR,
    on_event: |_, _| {
        Box::pin(async {
            CALLS.fetch_add(1, Ordering::SeqCst);
            anyhow::bail!("this module always fails")
        })
    },
};

const WORKS: Module = Module {
    name: "works",
    router: Router::new,
    migrator: &worker::MIGRATOR,
    on_event: |_, _| {
        Box::pin(async {
            CALLS.fetch_add(1, Ordering::SeqCst);
            Ok(())
        })
    },
};

#[sqlx::test(migrations = false)]
async fn every_module_is_called_even_after_one_fails(db: PgPool) {
    let app = platform::testing::app(db).await;
    let modules = [WORKS, FAILS, WORKS];
    let results = worker::deliver_to(&modules, &app, &platform::testing::event()).await;
    let worked: Vec<_> = results
        .iter()
        .map(|(name, result)| (*name, result.is_ok()))
        .collect();
    assert_eq!(worked, [("works", true), ("fails", false), ("works", true)]);
    assert_eq!(CALLS.load(Ordering::SeqCst), 3);
}

#[sqlx::test(migrations = false)]
async fn an_event_goes_to_every_module_in_core(db: PgPool) {
    core_service::migrate(&db).await.unwrap();
    let app = platform::testing::app(db).await;
    let results = worker::deliver(&app, &platform::testing::event()).await;
    let reached: Vec<_> = results.iter().map(|(name, _)| *name).collect();
    let all: Vec<_> = MODULES.iter().map(|module| module.name).collect();
    assert_eq!(reached, all);
}

#[sqlx::test(migrator = "worker::MIGRATOR")]
async fn the_migrations_stay_in_their_own_schema(db: PgPool) {
    assert_eq!(platform::testing::schemas(&db).await, ["worker"]);
}
