use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::time::{Duration, Instant};

use cache::{Cache, Key};
use testcontainers::core::{ContainerPort, WaitFor};
use testcontainers::runners::AsyncRunner;
use testcontainers::{ContainerAsync, GenericImage};
use tokio::net::{TcpListener, TcpStream};
use uuid::Uuid;

const SLOWER_AT_MOST: Duration = Duration::from_millis(150);

async fn redis() -> (ContainerAsync<GenericImage>, String) {
    let image = GenericImage::new("redis", "8")
        .with_exposed_port(ContainerPort::Tcp(6379))
        .with_wait_for(WaitFor::message_on_stdout("Ready to accept connections"));
    let container = image.start().await.unwrap();
    let port = container.get_host_port_ipv4(6379).await.unwrap();
    (container, format!("redis://127.0.0.1:{port}"))
}

async fn closed_address() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    drop(listener);
    format!("redis://127.0.0.1:{port}")
}

async fn frozen_address() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        let mut held = Vec::new();
        while let Ok((socket, _)) = listener.accept().await {
            held.push(socket);
        }
    });
    format!("redis://127.0.0.1:{port}")
}

async fn load_counting(cache: &Cache, key: Key, loads: &AtomicU32) -> u32 {
    cache
        .get_or(key, async { Ok(loads.fetch_add(1, Ordering::SeqCst) + 1) })
        .await
        .unwrap()
}

#[tokio::test]
async fn without_redis_every_answer_is_loaded_again() {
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
async fn without_redis_each_copy_counts_alone() {
    let first = Cache::connect(None).await;
    let second = Cache::connect(None).await;
    let mut allowed = 0;
    for _ in 0..60 {
        allowed += u32::from(first.allow("client", 50).await);
        allowed += u32::from(second.allow("client", 50).await);
    }
    assert_eq!(allowed, 100);
}

#[tokio::test]
async fn a_stopped_redis_gives_right_answers_and_own_counts() {
    let url = closed_address().await;
    let first = Cache::connect(Some(&url)).await;
    let second = Cache::connect(Some(&url)).await;
    let loads = AtomicU32::new(0);
    let key = Key::Dashboard(Uuid::now_v7());
    assert_eq!(load_counting(&first, key, &loads).await, 1);
    let mut allowed = 0;
    for _ in 0..20 {
        allowed += u32::from(first.allow("client", 10).await);
        allowed += u32::from(second.allow("client", 10).await);
    }
    assert_eq!(allowed, 20);
}

#[tokio::test]
async fn a_frozen_redis_costs_at_most_150_ms_and_answers_stay_right() {
    let url = frozen_address().await;
    let started = Instant::now();
    let cache = Cache::connect(Some(&url)).await;
    let hospital = Uuid::now_v7();
    let answer = cache
        .get_or(Key::Departments(hospital), async { Ok(vec![7, 8]) })
        .await
        .unwrap();
    assert_eq!(answer, vec![7, 8]);
    assert!(started.elapsed() < SLOWER_AT_MOST);
    let again = Instant::now();
    let allowed = cache.allow("client", 1).await;
    let refused = cache.allow("client", 1).await;
    assert!(allowed && !refused);
    assert!(again.elapsed() < SLOWER_AT_MOST);
}

#[tokio::test]
async fn an_answer_is_kept_until_it_is_forgotten() {
    let (_container, url) = redis().await;
    let cache = Cache::connect(Some(&url)).await;
    let loads = AtomicU32::new(0);
    let hospital = Uuid::now_v7();
    assert_eq!(
        load_counting(&cache, Key::Departments(hospital), &loads).await,
        1
    );
    assert_eq!(
        load_counting(&cache, Key::Departments(hospital), &loads).await,
        1
    );
    cache.forget(Key::Departments(hospital)).await;
    assert_eq!(
        load_counting(&cache, Key::Departments(hospital), &loads).await,
        2
    );
}

#[tokio::test]
async fn dashboard_figures_expire_after_30_seconds_and_lists_after_10_minutes() {
    let (_container, url) = redis().await;
    let cache = Cache::connect(Some(&url)).await;
    let hospital = Uuid::now_v7();
    let loads = AtomicU32::new(0);
    load_counting(&cache, Key::Dashboard(hospital), &loads).await;
    load_counting(&cache, Key::Departments(hospital), &loads).await;
    let mut connection = redis::Client::open(url.as_str())
        .unwrap()
        .get_multiplexed_async_connection()
        .await
        .unwrap();
    let dashboard: i64 = redis::cmd("TTL")
        .arg(format!("cache:dashboard:{hospital}"))
        .query_async(&mut connection)
        .await
        .unwrap();
    let departments: i64 = redis::cmd("TTL")
        .arg(format!("cache:departments:{hospital}"))
        .query_async(&mut connection)
        .await
        .unwrap();
    assert!((1..=30).contains(&dashboard));
    assert!((31..=600).contains(&departments));
}

#[tokio::test]
async fn two_copies_share_one_limit() {
    let (_container, url) = redis().await;
    let first = Cache::connect(Some(&url)).await;
    let second = Cache::connect(Some(&url)).await;
    let mut tasks = Vec::new();
    for index in 0..400 {
        let copy = if index % 2 == 0 {
            first.clone()
        } else {
            second.clone()
        };
        tasks.push(tokio::spawn(
            async move { copy.allow("busy client", 100).await },
        ));
    }
    let mut allowed = 0;
    for task in tasks {
        allowed += u32::from(task.await.unwrap());
    }
    assert_eq!(allowed, 100);
}

#[tokio::test]
async fn a_redis_stopped_after_start_keeps_answers_right() {
    let (container, url) = redis().await;
    let cache = Cache::connect(Some(&url)).await;
    let hospital = Uuid::now_v7();
    let loads = AtomicU32::new(0);
    load_counting(&cache, Key::Departments(hospital), &loads).await;
    container.stop().await.unwrap();
    let started = Instant::now();
    assert_eq!(
        load_counting(&cache, Key::Departments(hospital), &loads).await,
        2
    );
    assert!(started.elapsed() < SLOWER_AT_MOST);
    assert!(cache.allow("client", 1).await);
    assert!(!cache.allow("client", 1).await);
}

#[tokio::test]
async fn a_redis_frozen_after_start_costs_at_most_150_ms() {
    let (container, url) = redis().await;
    let cache = Cache::connect(Some(&url)).await;
    let hospital = Uuid::now_v7();
    let loads = AtomicU32::new(0);
    load_counting(&cache, Key::Departments(hospital), &loads).await;
    container.pause().await.unwrap();
    let started = Instant::now();
    assert_eq!(
        load_counting(&cache, Key::Departments(hospital), &loads).await,
        2
    );
    assert!(started.elapsed() < SLOWER_AT_MOST);
    container.unpause().await.unwrap();
}

#[tokio::test]
async fn many_requests_at_once_against_a_frozen_redis_are_all_fast() {
    let url = frozen_address().await;
    let cache = Cache::connect(Some(&url)).await;
    tokio::time::sleep(Duration::from_millis(2100)).await;
    let started = Instant::now();
    let mut tasks = Vec::new();
    for _ in 0..20 {
        let copy = cache.clone();
        tasks.push(tokio::spawn(async move {
            copy.get_or(Key::Dashboard(Uuid::now_v7()), async { Ok(1) })
                .await
                .unwrap()
        }));
    }
    for task in tasks {
        assert_eq!(task.await.unwrap(), 1);
    }
    assert!(started.elapsed() < SLOWER_AT_MOST);
}

#[tokio::test]
async fn a_forget_during_a_freeze_is_not_lost() {
    let (container, url) = redis().await;
    let cache = Cache::connect(Some(&url)).await;
    let hospital = Uuid::now_v7();
    let loads = AtomicU32::new(0);
    load_counting(&cache, Key::Departments(hospital), &loads).await;
    container.pause().await.unwrap();
    cache.forget(Key::Departments(hospital)).await;
    container.unpause().await.unwrap();
    tokio::time::sleep(Duration::from_millis(2100)).await;
    assert_eq!(
        load_counting(&cache, Key::Departments(hospital), &loads).await,
        2
    );
}

struct Wire {
    url: String,
    is_cut: Arc<AtomicBool>,
}

async fn wire_to(url: &str) -> Wire {
    let redis = url.trim_start_matches("redis://").to_owned();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let is_cut = Arc::new(AtomicBool::new(false));
    let cut = is_cut.clone();
    tokio::spawn(async move {
        while let Ok((mut near, _)) = listener.accept().await {
            if cut.load(Ordering::SeqCst) {
                continue;
            }
            let (redis, cut) = (redis.clone(), cut.clone());
            tokio::spawn(async move {
                let mut far = TcpStream::connect(redis).await.unwrap();
                let wait_for_cut = async {
                    while !cut.load(Ordering::SeqCst) {
                        tokio::time::sleep(Duration::from_millis(5)).await;
                    }
                };
                tokio::select! {
                    _ = tokio::io::copy_bidirectional(&mut near, &mut far) => {}
                    _ = wait_for_cut => {}
                }
            });
        }
    });
    Wire {
        url: format!("redis://{address}"),
        is_cut,
    }
}

#[tokio::test]
async fn a_change_missed_by_redis_reaches_the_other_copy_soon_after() {
    let (_container, url) = redis().await;
    let wire = wire_to(&url).await;
    let changing = Cache::connect(Some(&wire.url)).await;
    let reading = Cache::connect(Some(&url)).await;
    let hospital = Uuid::now_v7();
    let loads = AtomicU32::new(0);
    load_counting(&changing, Key::Departments(hospital), &loads).await;
    assert_eq!(
        load_counting(&reading, Key::Departments(hospital), &loads).await,
        1
    );

    wire.is_cut.store(true, Ordering::SeqCst);
    tokio::time::sleep(Duration::from_millis(50)).await;
    changing.forget(Key::Departments(hospital)).await;
    wire.is_cut.store(false, Ordering::SeqCst);

    tokio::time::sleep(Duration::from_secs(2)).await;
    assert_eq!(
        load_counting(&reading, Key::Departments(hospital), &loads).await,
        2
    );
}

#[tokio::test]
async fn a_list_loaded_before_a_change_is_not_kept_after_it() {
    let (_container, url) = redis().await;
    let cache = Cache::connect(Some(&url)).await;
    let hospital = Uuid::now_v7();
    let before = cache
        .get_or(Key::Departments(hospital), async {
            cache.forget(Key::Departments(hospital)).await;
            Ok("before the change".to_owned())
        })
        .await
        .unwrap();
    assert_eq!(before, "before the change");
    let after = cache
        .get_or(Key::Departments(hospital), async {
            Ok("after the change".to_owned())
        })
        .await
        .unwrap();
    assert_eq!(after, "after the change");
}
