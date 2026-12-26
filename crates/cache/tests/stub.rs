use cache::{Cache, Key};
use uuid::Uuid;

#[tokio::test]
async fn every_answer_is_loaded_again() {
    let cache = Cache::connect(None).await;
    let hospital = Uuid::now_v7();
    for expected in [1, 2] {
        let answer = cache
            .get_or(Key::Departments(hospital), async { Ok(expected) })
            .await
            .unwrap();
        assert_eq!(answer, expected);
    }
}

#[tokio::test]
async fn a_failed_load_is_passed_on() {
    let cache = Cache::connect(None).await;
    let answer = cache
        .get_or::<i32, _>(Key::Dashboard(Uuid::now_v7()), async {
            anyhow::bail!("the database is down")
        })
        .await;
    assert!(answer.is_err());
}

#[tokio::test]
async fn requests_are_refused_until_they_can_be_counted() {
    let cache = Cache::connect(None).await;
    assert!(!cache.allow("a client", 100).await);
}
