use core_service::MODULES;
use sqlx::PgPool;

#[sqlx::test(migrations = false)]
async fn an_event_reaches_every_module_even_after_one_fails(db: PgPool) {
    let app = platform::testing::app(db).await;
    let results = worker::deliver(&app, &platform::testing::event()).await;
    let reached: Vec<_> = results.iter().map(|(name, _)| *name).collect();
    let all: Vec<_> = MODULES.iter().map(|module| module.name).collect();
    assert_eq!(reached, all);
    for (name, result) in results {
        let error = result.unwrap_err().to_string();
        assert!(error.starts_with(name), "{name}: {error}");
    }
}

#[sqlx::test(migrator = "worker::MIGRATOR")]
async fn the_migrations_stay_in_their_own_schema(db: PgPool) {
    assert_eq!(platform::testing::schemas(&db).await, ["worker"]);
}
