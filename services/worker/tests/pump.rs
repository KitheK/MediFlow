use std::{
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

use axum::Router;
use core_service::Module;
use platform::{App, Event};
use sqlx::PgPool;
use uuid::Uuid;
use wiremock::{
    Mock, MockServer, ResponseTemplate,
    matchers::{method, path},
};
use worker::National;

static LOG: Mutex<Vec<(&'static str, Uuid)>> = Mutex::new(Vec::new());
static B_REFUSES: AtomicBool = AtomicBool::new(false);

const FIRST: Module = Module {
    name: "first",
    router: Router::new,
    migrator: &worker::MIGRATOR,
    on_event: |_, event| {
        let id = event.id;
        Box::pin(async move {
            LOG.lock().unwrap().push(("first", id));
            Ok(())
        })
    },
};

const SECOND: Module = Module {
    name: "second",
    router: Router::new,
    migrator: &worker::MIGRATOR,
    on_event: |_, event| {
        let id = event.id;
        let refuses = event.kind == "stuck" && B_REFUSES.load(Ordering::SeqCst);
        Box::pin(async move {
            if refuses {
                anyhow::bail!("not now");
            }
            LOG.lock().unwrap().push(("second", id));
            Ok(())
        })
    },
};

async fn setup(db: PgPool) -> App {
    platform::MIGRATOR.run(&db).await.unwrap();
    worker::MIGRATOR.run(&db).await.unwrap();
    platform::testing::app(db).await
}

async fn publish(app: &App, kind: &str) -> Uuid {
    let mut event = platform::testing::event();
    event.kind = kind.into();
    let id = event.id;
    let mut tx = app.db.begin().await.unwrap();
    platform::publish(&mut tx, event).await.unwrap();
    tx.commit().await.unwrap();
    id
}

async fn pump_until(
    app: &App,
    national: Option<&National>,
    done: impl Fn(&anyhow::Result<usize>) -> bool,
) {
    for _ in 0..100 {
        let result = worker::pump(app, &[FIRST, SECOND], national, 10).await;
        if done(&result) {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("the worker never got there");
}

fn seen(name: &str, ids: &[Uuid]) -> Vec<Uuid> {
    LOG.lock()
        .unwrap()
        .iter()
        .filter(|(who, id)| *who == name && ids.contains(id))
        .map(|(_, id)| *id)
        .collect()
}

#[sqlx::test(migrations = false)]
async fn a_stop_mid_delivery_loses_nothing_and_repeats_nothing(db: PgPool) {
    let app = setup(db).await;
    let one = publish(&app, "plain").await;
    let two = publish(&app, "stuck").await;
    let three = publish(&app, "plain").await;
    let ids = [one, two, three];

    B_REFUSES.store(true, Ordering::SeqCst);
    pump_until(&app, None, |result| result.is_err()).await;
    assert_eq!(seen("second", &ids), [one]);
    assert_eq!(seen("first", &ids), [one, two]);

    B_REFUSES.store(false, Ordering::SeqCst);
    let mut total = 0;
    while total < 2 {
        let done = worker::pump(&app, &[FIRST, SECOND], None, 10)
            .await
            .unwrap();
        total += done;
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(total, 2);
    assert_eq!(seen("first", &ids), ids);
    assert_eq!(seen("second", &ids), ids);

    assert_eq!(
        worker::pump(&app, &[FIRST, SECOND], None, 10)
            .await
            .unwrap(),
        0
    );
    assert_eq!(seen("first", &ids), ids);
}

#[sqlx::test(migrations = false)]
async fn the_national_service_gets_each_event_once_through_its_internal_address(db: PgPool) {
    let app = setup(db).await;
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/internal/events"))
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;
    let national = National::new(&server.uri()).unwrap();
    let ids = [publish(&app, "plain").await, publish(&app, "plain").await];

    let mut total = 0;
    while total < 2 {
        total += worker::pump(&app, &[], Some(&national), 10).await.unwrap();
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    worker::pump(&app, &[], Some(&national), 10).await.unwrap();

    let bodies: Vec<serde_json::Value> = server
        .received_requests()
        .await
        .unwrap()
        .iter()
        .map(|request| request.body_json().unwrap())
        .collect();
    for body in &bodies {
        let mut keys: Vec<&str> = body
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        keys.sort();
        assert_eq!(keys, ["at", "data", "id", "kind", "region", "subject"]);
        assert_eq!(body["region"], "north");
    }

    let received: Vec<Event> = server
        .received_requests()
        .await
        .unwrap()
        .iter()
        .map(|request| request.body_json().unwrap())
        .collect();
    assert_eq!(
        received.iter().map(|event| event.id).collect::<Vec<_>>(),
        ids
    );
}

#[sqlx::test(migrations = false)]
async fn a_refusal_from_the_national_service_is_retried_without_repeating_modules(db: PgPool) {
    let app = setup(db).await;
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(503))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;
    let national = National::new(&server.uri()).unwrap();
    let id = publish(&app, "plain").await;

    pump_until(&app, Some(&national), |result| result.is_err()).await;
    pump_until(&app, Some(&national), |result| matches!(result, Ok(1))).await;
    assert_eq!(seen("first", &[id]), [id]);
    assert_eq!(seen("second", &[id]), [id]);
    assert_eq!(server.received_requests().await.unwrap().len(), 2);
}

#[sqlx::test(migrations = false)]
async fn an_event_that_commits_late_is_not_skipped(db: PgPool) {
    let app = setup(db).await;
    let mut early = platform::testing::event();
    early.kind = "plain".into();
    let early_id = early.id;
    let mut open = app.db.begin().await.unwrap();
    platform::publish(&mut open, early).await.unwrap();
    let later = publish(&app, "plain").await;

    assert_eq!(worker::pump(&app, &[FIRST], None, 10).await.unwrap(), 0);
    assert!(seen("first", &[early_id, later]).is_empty());

    open.commit().await.unwrap();
    let mut total = 0;
    while total < 2 {
        total += worker::pump(&app, &[FIRST], None, 10).await.unwrap();
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(seen("first", &[early_id, later]), [early_id, later]);
}
