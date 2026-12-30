use sqlx::PgPool;

#[sqlx::test(migrations = false)]
async fn the_migrations_stay_in_their_own_schema(db: PgPool) {
    patients::MIGRATOR.run(&db).await.unwrap();
    let before = platform::testing::schemas(&db).await;
    medicines::MIGRATOR.run(&db).await.unwrap();
    let added: Vec<String> = platform::testing::schemas(&db)
        .await
        .into_iter()
        .filter(|schema| !before.contains(schema))
        .collect();
    assert_eq!(added, ["medicines"]);
}

#[sqlx::test(migrations = false)]
async fn an_event_is_refused_until_it_is_handled(db: PgPool) {
    let app = platform::testing::app(db).await;
    assert!(
        medicines::on_event(&app, &platform::testing::event())
            .await
            .is_err()
    );
}
