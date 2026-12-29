use sqlx::PgPool;

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn the_migrations_stay_in_their_own_schema(db: PgPool) {
    assert_eq!(platform::testing::schemas(&db).await, ["audit"]);
}

#[sqlx::test(migrator = "audit::MIGRATOR")]
async fn an_event_is_refused_until_it_is_handled(db: PgPool) {
    let app = platform::testing::app(db).await;
    assert!(
        audit::on_event(&app, &platform::testing::event())
            .await
            .is_err()
    );
}
