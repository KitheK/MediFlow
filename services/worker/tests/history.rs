use aws_sdk_s3::Client;
use chrono::NaiveDate;
use sqlx::PgPool;
use wiremock::{
    Mock, MockServer, ResponseTemplate,
    matchers::{header, method, path},
};
use worker::{chain, seal::Store};

static GATE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

async fn setup(db: &PgPool, ages: &[&str]) -> tokio::sync::MutexGuard<'static, ()> {
    let gate = GATE.lock().await;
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
    gate
}

async fn chained(db: &PgPool, wanted: usize) {
    let mut total = 0;
    for _ in 0..100 {
        total += chain::extend_all(db).await.unwrap();
        if total >= wanted {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    panic!("only {total} entries were chained");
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
    let _gate = setup(&db, &["3 days", "2 days", "10 seconds"]).await;
    chained(&db, 2).await;
    assert_eq!(chain::extend(&db, 10).await.unwrap(), 0);
    assert_eq!(chain::check(&db).await.unwrap(), 2);
}

#[sqlx::test(migrations = false)]
async fn a_changed_entry_is_detected(db: PgPool) {
    let _gate = setup(&db, &["3 days", "2 days", "1 day"]).await;
    chained(&db, 3).await;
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
    let _gate = setup(&db, &["3 days", "2 days", "1 day"]).await;
    chained(&db, 3).await;
    tamper(&db, "delete from audit.entries where position = 3").await;
    let error = chain::check(&db).await.unwrap_err().to_string();
    assert!(error.contains("entry 3 was removed"), "{error}");
}

#[sqlx::test(migrations = false)]
async fn a_day_is_sealed_once_with_a_lock_that_cannot_be_shortened(db: PgPool) {
    let _gate = setup(&db, &["3 days", "2 days"]).await;
    chained(&db, 2).await;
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
    let _gate = setup(&db, &["3 days"]).await;
    chained(&db, 1).await;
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
    let _gate = setup(&db, &["1 day"]).await;
    let server = MockServer::start().await;
    let day = NaiveDate::from_ymd_opt(2020, 1, 1).unwrap();
    assert!(
        !worker::seal::seal_day(&db, &store(&server), day)
            .await
            .unwrap()
    );
}

#[sqlx::test(migrations = false)]
async fn an_entry_that_commits_late_is_still_chained(db: PgPool) {
    let _gate = setup(&db, &[]).await;
    let insert = "insert into audit.entries (id, at, person, role, action, part, record) \
                  values (gen_random_uuid(), now() - interval '1 day', gen_random_uuid(), 'doctor', 'viewed', 'patient', gen_random_uuid())";
    let mut open = db.begin().await.unwrap();
    sqlx::query(insert).execute(&mut *open).await.unwrap();
    sqlx::query(insert).execute(&db).await.unwrap();
    assert_eq!(chain::extend_all(&db).await.unwrap(), 0);
    open.commit().await.unwrap();
    chained(&db, 2).await;
    tamper(
        &db,
        "update audit.entries set role = 'admin' where position = 1",
    )
    .await;
    let error = chain::check(&db).await.unwrap_err().to_string();
    assert!(error.contains("entry 1 was changed"), "{error}");
}

#[sqlx::test(migrations = false)]
async fn check_chains_old_entries_first(db: PgPool) {
    let _gate = setup(&db, &["3 days", "2 days"]).await;
    chained(&db, 2).await;
    assert_eq!(chain::check(&db).await.unwrap(), 2);
}

#[sqlx::test(migrations = false)]
async fn a_seal_covers_every_old_entry_of_the_day(db: PgPool) {
    let _gate = setup(&db, &[]).await;
    sqlx::query(
        "insert into audit.entries (id, at, person, role, action, part, record) \
         select gen_random_uuid(), now() - interval '3 days', gen_random_uuid(), 'doctor', 'viewed', 'patient', gen_random_uuid() \
         from generate_series(1, 2500)",
    )
    .execute(&db)
    .await
    .unwrap();
    chained(&db, 2500).await;
    let server = MockServer::start().await;
    Mock::given(method("PUT"))
        .respond_with(ResponseTemplate::new(200))
        .mount(&server)
        .await;
    let day = chrono::Utc::now().date_naive() - chrono::Days::new(3);
    assert!(
        worker::seal::seal_day(&db, &store(&server), day)
            .await
            .unwrap()
    );
    let put = &server.received_requests().await.unwrap()[0];
    let body: serde_json::Value = serde_json::from_slice(&put.body).unwrap();
    assert_eq!(body["position"], 2500);
}
