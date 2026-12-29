use aws_sdk_s3::Client;
use chrono::NaiveDate;
use sqlx::PgPool;
use wiremock::{
    Mock, MockServer, ResponseTemplate,
    matchers::{header, method, path},
};
use worker::{chain, seal::Store};

async fn setup(db: &PgPool, ages: &[&str]) {
    audit::MIGRATOR.run(db).await.unwrap();
    worker::MIGRATOR.run(db).await.unwrap();
    for age in ages {
        sqlx::query(
            "insert into audit.entries (id, at, person, role, action, part, record) \
             values (gen_random_uuid(), now() - $1::interval, gen_random_uuid(), 'doctor', 'viewed', 'patient', gen_random_uuid())",
        )
        .bind(age)
        .execute(db)
        .await
        .unwrap();
    }
}

async fn tamper(db: &PgPool, sql: &'static str) {
    let mut tx = db.begin().await.unwrap();
    sqlx::query("set local session_replication_role = replica")
        .execute(&mut *tx)
        .await
        .unwrap();
    sqlx::query("alter table audit.entries disable trigger user")
        .execute(&mut *tx)
        .await
        .unwrap();
    sqlx::query(sql).execute(&mut *tx).await.unwrap();
    tx.commit().await.unwrap();
}

fn store(server: &MockServer) -> Store {
    let config = aws_sdk_s3::Config::builder()
        .behavior_version_latest()
        .region(aws_sdk_s3::config::Region::new("us-east-1"))
        .credentials_provider(aws_sdk_s3::config::Credentials::new(
            "a", "b", None, None, "t",
        ))
        .endpoint_url(server.uri())
        .force_path_style(true)
        .build();
    Store {
        client: Client::from_conf(config),
        bucket: "seals".into(),
    }
}

#[sqlx::test(migrations = false)]
async fn an_untouched_history_checks_out_and_young_entries_wait(db: PgPool) {
    setup(&db, &["3 days", "2 days", "10 seconds"]).await;
    assert_eq!(chain::extend(&db, 10).await.unwrap(), 2);
    assert_eq!(chain::extend(&db, 10).await.unwrap(), 0);
    assert_eq!(chain::check(&db).await.unwrap(), 2);
}

#[sqlx::test(migrations = false)]
async fn a_changed_entry_is_detected(db: PgPool) {
    setup(&db, &["3 days", "2 days", "1 day"]).await;
    chain::extend(&db, 10).await.unwrap();
    tamper(
        &db,
        "update audit.entries set role = 'admin' where position = 2",
    )
    .await;
    let error = chain::check(&db).await.unwrap_err().to_string();
    assert!(error.contains("entry 2 was changed"), "{error}");
}

#[sqlx::test(migrations = false)]
async fn a_removed_entry_is_detected(db: PgPool) {
    setup(&db, &["3 days", "2 days", "1 day"]).await;
    chain::extend(&db, 10).await.unwrap();
    tamper(&db, "delete from audit.entries where position = 3").await;
    let error = chain::check(&db).await.unwrap_err().to_string();
    assert!(error.contains("entry 3 was removed"), "{error}");
}

#[sqlx::test(migrations = false)]
async fn a_day_is_sealed_once_with_a_lock_that_cannot_be_shortened(db: PgPool) {
    setup(&db, &["3 days", "2 days"]).await;
    let server = MockServer::start().await;
    let day = chrono::Utc::now().date_naive() - chrono::Days::new(3);
    Mock::given(method("PUT"))
        .and(path(format!("/seals/seals/{day}.json")))
        .and(header("if-none-match", "*"))
        .and(header("x-amz-object-lock-mode", "COMPLIANCE"))
        .respond_with(ResponseTemplate::new(200))
        .expect(1)
        .mount(&server)
        .await;
    assert!(
        worker::seal::seal_day(&db, &store(&server), day)
            .await
            .unwrap()
    );
}

#[sqlx::test(migrations = false)]
async fn sealing_a_sealed_day_again_changes_nothing(db: PgPool) {
    setup(&db, &["3 days"]).await;
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .respond_with(ResponseTemplate::new(412))
        .mount(&server)
        .await;
    let day = chrono::Utc::now().date_naive() - chrono::Days::new(3);
    assert!(
        !worker::seal::seal_day(&db, &store(&server), day)
            .await
            .unwrap()
    );
}

#[sqlx::test(migrations = false)]
async fn a_day_without_entries_writes_no_seal(db: PgPool) {
    setup(&db, &["1 day"]).await;
    let server = MockServer::start().await;
    let day = NaiveDate::from_ymd_opt(2020, 1, 1).unwrap();
    assert!(
        !worker::seal::seal_day(&db, &store(&server), day)
            .await
            .unwrap()
    );
}
