use aws_sdk_s3::Client;
use sqlx::PgPool;
use testcontainers::{
    GenericImage, ImageExt,
    core::{ContainerPort, WaitFor},
    runners::AsyncRunner,
};
use worker::seal::{Store, key};

#[sqlx::test(migrations = false)]
async fn a_sealed_day_cannot_be_rewritten_or_deleted(db: PgPool) {
    audit::MIGRATOR.run(&db).await.unwrap();
    worker::MIGRATOR.run(&db).await.unwrap();
    sqlx::query(
        "insert into audit.entries (id, at, person, role, action, part, record) \
         values (gen_random_uuid(), now() - interval '3 days', gen_random_uuid(), 'doctor', 'viewed', 'patient', gen_random_uuid())",
    )
    .execute(&db)
    .await
    .unwrap();
    let container = GenericImage::new("quay.io/minio/minio", "RELEASE.2025-04-22T22-12-26Z")
        .with_exposed_port(ContainerPort::Tcp(9000))
        .with_wait_for(WaitFor::message_on_stdout("API:"))
        .with_env_var("MINIO_ROOT_USER", "sealuser")
        .with_env_var("MINIO_ROOT_PASSWORD", "sealpassword")
        .with_cmd(["server", "/data"])
        .start()
        .await
        .unwrap();
    let port = container.get_host_port_ipv4(9000).await.unwrap();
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
    client
        .create_bucket()
        .bucket("seals")
        .object_lock_enabled_for_bucket(true)
        .send()
        .await
        .unwrap();
    let store = Store {
        client,
        bucket: "seals".into(),
    };
    let day = chrono::Utc::now().date_naive() - chrono::Days::new(3);
    let mut sealed = false;
    for _ in 0..100 {
        sealed = worker::seal::seal_day(&db, &store, day).await.unwrap();
        if sealed {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    assert!(sealed);
    assert!(!worker::seal::seal_day(&db, &store, day).await.unwrap());
    let head = store
        .client
        .head_object()
        .bucket("seals")
        .key(key(day))
        .send()
        .await
        .unwrap();
    let version = head.version_id().unwrap().to_owned();
    let deleted = store
        .client
        .delete_object()
        .bucket("seals")
        .key(key(day))
        .version_id(version)
        .send()
        .await;
    assert!(deleted.is_err(), "a sealed day was deleted");
    assert_eq!(worker::seal::check_seals(&db, &store).await.unwrap(), 1);
}
