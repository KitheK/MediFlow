use sqlx::PgPool;

#[sqlx::test(migrator = "mpi::MIGRATOR")]
async fn the_migrations_stay_in_their_own_schema(db: PgPool) {
    assert_eq!(platform::testing::schemas(&db).await, ["mpi"]);
}
