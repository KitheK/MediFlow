use sqlx::PgPool;

#[sqlx::test(migrations = false)]
async fn the_migrations_stay_in_their_own_schema(db: PgPool) {
    patients::MIGRATOR.run(&db).await.unwrap();
    findings::MIGRATOR.run(&db).await.unwrap();
    assert_eq!(
        platform::testing::schemas(&db).await,
        ["findings", "patients"]
    );
}

#[sqlx::test(migrations = false)]
async fn an_event_is_refused_until_it_is_handled(db: PgPool) {
    let app = platform::testing::app(db).await;
    assert!(
        findings::on_event(&app, &platform::testing::event())
            .await
            .is_err()
    );
}
