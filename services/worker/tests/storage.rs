use aws_sdk_s3::Client;
use chrono::NaiveDate;
use sqlx::PgPool;
use testcontainers::{GenericImage, ImageExt, core::ContainerPort, runners::AsyncRunner};
use worker::seal::{Store, key};

#[sqlx::test(migrations = false)]
async fn a_sealed_day_cannot_be_rewritten_deleted_or_hidden(db: PgPool) {
    audit::MIGRATOR.run(&db).await.unwrap();
    worker::MIGRATOR.run(&db).await.unwrap();
    sqlx::query(
        "insert into audit.entries (id, at, person, role, action, part, record) \
         values (gen_random_uuid(), now() - interval '3 days', gen_random_uuid(), 'doctor', 'viewed', 'patient', gen_random_uuid())",
    )
    .execute(&db)
    .await
    .unwrap();
    let container = GenericImage::new("chrislusf/seaweedfs", "4.59")
        .with_exposed_port(ContainerPort::Tcp(8333))
        .with_env_var("AWS_ACCESS_KEY_ID", "sealuser")
        .with_env_var("AWS_SECRET_ACCESS_KEY", "sealpassword")
        .with_cmd(["mini", "-s3.port=8333"])
        .start()
        .await
        .unwrap();
    let port = container.get_host_port_ipv4(8333).await.unwrap();
    let config = aws_sdk_s3::Config::builder()
        .behavior_version_latest()
        .region(aws_sdk_s3::config::Region::new("us-east-1"))
        .credentials_provider(aws_sdk_s3::config::Credentials::new(
            "sealuser",
            "sealpassword",
            None,
            None,
            "t",
        ))
        .endpoint_url(format!("http://127.0.0.1:{port}"))
        .force_path_style(true)
        .build();
    let client = Client::from_conf(config);
    let mut made = Err("the storage never started".to_owned());
    for _ in 0..60 {
        made = client
            .create_bucket()
            .bucket("seals")
            .object_lock_enabled_for_bucket(true)
            .send()
            .await
            .map(|_| ())
            .map_err(|error| format!("{error:?}"));
        if made.is_ok() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    }
    made.unwrap();
    let store = Store {
        client,
        bucket: "seals".into(),
    };
    let today = chrono::Utc::now().date_naive();
    let [first, second, yesterday] = [3, 2, 1].map(|days| today - chrono::Days::new(days));
    assert!(problem(&db, &store).await.contains("no day is sealed"));
    let mut sealed = false;
    for _ in 0..100 {
        sealed = worker::seal::seal_day(&db, &store, first).await.unwrap();
        if sealed {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    assert!(sealed);
    assert!(
        !worker::seal::seal_day(&db, &store, first)
            .await
            .unwrap()
    );
    let missing = format!("{second} has no seal");
    assert!(problem(&db, &store).await.contains(&missing));

    let original = read(&store, first, None).await;
    let unlocked = write(&store, second, original.1.clone()).await;
    assert!(problem(&db, &store).await.contains("is not locked"));
    remove(&store, second, Some(unlocked)).await.unwrap();

    worker::seal::seal_missing(&db, &store, yesterday)
        .await
        .unwrap();
    assert_eq!(worker::seal::check_seals(&db, &store).await.unwrap(), 3);

    let locked = Some(original.0.clone());
    assert!(remove(&store, first, locked.clone()).await.is_err());
    write(&store, first, b"{}".to_vec()).await;
    assert!(problem(&db, &store).await.contains("was written over"));
    remove(&store, second, None).await.unwrap();
    assert!(problem(&db, &store).await.contains("was deleted"));
    assert_eq!(read(&store, first, locked).await, original);
}

async fn problem(db: &PgPool, store: &Store) -> String {
    let outcome = worker::seal::check_seals(db, store).await;
    outcome.unwrap_err().to_string()
}

async fn read(store: &Store, day: NaiveDate, version: Option<String>) -> (String, Vec<u8>) {
    let request = store.client.get_object().bucket("seals").key(key(day));
    let found = request.set_version_id(version).send().await.unwrap();
    let id = found.version_id().unwrap().to_owned();
    let body = found.body.collect().await.unwrap().into_bytes();
    (id, body.to_vec())
}

async fn write(store: &Store, day: NaiveDate, body: Vec<u8>) -> String {
    let request = store.client.put_object().bucket("seals").key(key(day));
    let written = request.body(body.into()).send().await.unwrap();
    written.version_id().unwrap().to_owned()
}

async fn remove(store: &Store, day: NaiveDate, version: Option<String>) -> Result<(), String> {
    let request = store.client.delete_object().bucket("seals").key(key(day));
    let outcome = request.set_version_id(version).send().await;
    outcome
        .map(|_| ())
        .map_err(|error| format!("{error:?}"))
}
