use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

use axum::{Router, body::Bytes, routing::post};
use platform::{ApiError, Limits, serve_until, subscriber};
use sqlx::PgPool;
use tokio::{net::TcpListener, sync::oneshot, task::JoinHandle};

#[derive(Clone, Default)]
struct Captured(Arc<Mutex<Vec<u8>>>);

impl std::io::Write for Captured {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

impl Captured {
    fn text(&self) -> String {
        String::from_utf8(self.0.lock().unwrap().clone()).unwrap()
    }
}

impl<'a> tracing_subscriber::fmt::MakeWriter<'a> for Captured {
    type Writer = Captured;

    fn make_writer(&'a self) -> Captured {
        self.clone()
    }
}

fn captured() -> Captured {
    static SHARED: std::sync::OnceLock<Captured> = std::sync::OnceLock::new();
    SHARED
        .get_or_init(|| {
            let captured = Captured::default();
            tracing::subscriber::set_global_default(subscriber(captured.clone())).unwrap();
            captured
        })
        .clone()
}

struct Running {
    url: String,
    stop: oneshot::Sender<()>,
    done: JoinHandle<anyhow::Result<()>>,
}

async fn start(router: Router, limits: Limits) -> Running {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let (stop, stopped) = oneshot::channel();
    let done = tokio::spawn(serve_until(listener, router, limits, async {
        let _ = stopped.await;
    }));
    Running { url, stop, done }
}

fn chunked_status(address: &str) -> String {
    use std::io::{BufRead, BufReader, Write};
    let mut stream = std::net::TcpStream::connect(address).unwrap();
    let mut request = String::from(
        "POST /echo HTTP/1.1\r\nhost: test\r\ntransfer-encoding: chunked\r\nconnection: close\r\n\r\n",
    );
    for _ in 0..4 {
        request.push_str("a\r\n0123456789\r\n");
    }
    request.push_str("0\r\n\r\n");
    stream.write_all(request.as_bytes()).unwrap();
    let mut first = String::new();
    BufReader::new(stream).read_line(&mut first).unwrap();
    first.trim_end().to_string()
}

fn slow(delay: Duration) -> Router {
    Router::new().route(
        "/slow",
        post(move || async move {
            tokio::time::sleep(delay).await;
            "finished"
        }),
    )
}

#[tokio::test]
async fn a_stop_finishes_requests_in_progress_and_then_refuses_new_ones() {
    let running = start(slow(Duration::from_millis(600)), Limits::default()).await;
    let client = reqwest::Client::new();
    let in_progress = tokio::spawn({
        let (client, url) = (client.clone(), format!("{}/slow", running.url));
        async move { client.post(url).send().await.unwrap().text().await.unwrap() }
    });
    tokio::time::sleep(Duration::from_millis(200)).await;

    running.stop.send(()).unwrap();
    tokio::time::sleep(Duration::from_millis(100)).await;
    let late = reqwest::Client::new()
        .post(format!("{}/slow", running.url))
        .send()
        .await;
    assert!(late.is_err());

    assert_eq!(in_progress.await.unwrap(), "finished");
    running.done.await.unwrap().unwrap();
}

#[tokio::test]
async fn a_request_over_the_size_limit_is_refused_with_413() {
    let router = Router::new().route(
        "/echo",
        post(|body: Bytes| async move { body.len().to_string() }),
    );
    let limits = Limits {
        max_body_bytes: 16,
        ..Limits::default()
    };
    let running = start(router, limits).await;
    let client = reqwest::Client::new();
    let url = format!("{}/echo", running.url);

    let small = client.post(&url).body(vec![0u8; 16]).send().await.unwrap();
    assert_eq!(small.status(), 200);
    let big = client.post(&url).body(vec![0u8; 17]).send().await.unwrap();
    assert_eq!(big.status(), 413);

    let address = running.url.trim_start_matches("http://").to_string();
    let status = tokio::task::spawn_blocking(move || chunked_status(&address))
        .await
        .unwrap();
    assert_eq!(status, "HTTP/1.1 413 Payload Too Large");
}

#[tokio::test]
async fn a_request_over_the_time_limit_is_refused_with_408() {
    let limits = Limits {
        request_timeout: Duration::from_millis(100),
        ..Limits::default()
    };
    let running = start(slow(Duration::from_secs(5)), limits).await;
    let response = reqwest::Client::new()
        .post(format!("{}/slow", running.url))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 408);
}

#[tokio::test]
async fn the_live_check_answers() {
    let running = start(Router::new(), Limits::default()).await;
    let response = reqwest::get(format!("{}/health/live", running.url))
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
}

#[tokio::test]
async fn no_answer_may_be_kept_by_a_browser() {
    let router = Router::new().route("/records", post(|body: Bytes| async move { body }));
    let limits = Limits {
        max_body_bytes: 4,
        ..Limits::default()
    };
    let running = start(router, limits).await;
    let client = reqwest::Client::new();
    let records = format!("{}/records", running.url);
    for (request, status) in [
        (client.post(&records).body("ok"), 200),
        (client.post(&records).body("too long"), 413),
        (client.get(format!("{}/nowhere", running.url)), 404),
    ] {
        let answer = request.send().await.unwrap();
        assert_eq!(answer.status(), status);
        assert_eq!(answer.headers()["cache-control"], "no-store");
    }
}

#[sqlx::test(migrator = "platform::MIGRATOR")]
async fn the_ready_check_follows_the_database(db: PgPool) {
    let running = start(platform::ready(db.clone()), Limits::default()).await;
    let url = format!("{}/health/ready", running.url);
    assert_eq!(reqwest::get(&url).await.unwrap().status(), 200);
    db.close().await;
    assert_eq!(reqwest::get(&url).await.unwrap().status(), 503);
}

#[tokio::test]
async fn names_and_record_contents_never_reach_the_logs() {
    let captured = captured();
    let router = Router::new().route(
        "/records",
        post(|body: Bytes| async move {
            let _ = body;
            Err::<(), _>(ApiError::from(anyhow::anyhow!(
                "could not save Amara Okafor"
            )))
        }),
    );
    let running = start(router, Limits::default()).await;

    let response = reqwest::Client::new()
        .post(format!("{}/records?name=Amara%20Okafor", running.url))
        .header("authorization", "Bearer Amara-Okafor-token")
        .header("x-patient", "Amara Okafor")
        .body(r#"{"name":"Amara Okafor","birth_date":"1984-03-02","diagnosis":"asthma"}"#)
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 500);
    let answer = response.text().await.unwrap();
    assert_eq!(
        answer,
        r#"{"code":"internal","message":"Something went wrong. Try again."}"#
    );

    let logs = captured.text();
    assert!(logs.contains("/records"));
    for secret in ["Amara", "Okafor", "1984-03-02", "asthma", "birth_date"] {
        assert!(!logs.contains(secret), "{secret} reached the logs: {logs}");
    }
}

#[tokio::test]
async fn a_name_typed_into_an_address_never_reaches_the_logs() {
    let captured = captured();
    let router = Router::new().route(
        "/people/{person_id}",
        axum::routing::get(|| async { "fine" }),
    );
    let running = start(router, Limits::default()).await;
    for (address, status) in [
        ("people/Zainab%20Otieno", 200),
        ("lost/Zainab%20Otieno", 404),
    ] {
        let response = reqwest::get(format!("{}/{address}", running.url))
            .await
            .unwrap();
        assert_eq!(response.status(), status);
    }
    let logs = captured.text();
    assert!(logs.contains("/people/{person_id}"), "{logs}");
    assert!(logs.contains("no such address"), "{logs}");
    assert!(!logs.contains("Zainab") && !logs.contains("Otieno"), "{logs}");
}

#[tokio::test]
async fn a_successful_request_is_logged_with_its_path_only() {
    let captured = captured();
    let router = Router::new().route("/ok", axum::routing::get(|| async { "fine" }));
    let running = start(router, Limits::default()).await;
    let response = reqwest::get(format!("{}/ok?name=Amara", running.url))
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    let logs = captured.text();
    assert!(logs.contains("/ok") && logs.contains("200"), "{logs}");
    assert!(!logs.contains("Amara"), "{logs}");
}

#[tokio::test]
async fn every_api_error_answers_with_the_contract_shape() {
    use axum::response::IntoResponse;
    let cases = [
        (ApiError::BadRequest, 400, "bad_request"),
        (ApiError::NotFound, 404, "not_found"),
        (ApiError::Conflict, 409, "outdated_version"),
        (ApiError::Internal, 500, "internal"),
        (ApiError::from(sqlx::Error::RowNotFound), 404, "not_found"),
    ];
    for (error, status, code) in cases {
        let response = error.into_response();
        assert_eq!(response.status().as_u16(), status);
        let body = http_body_util::BodyExt::collect(response.into_body())
            .await
            .unwrap()
            .to_bytes();
        let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(json["code"], code);
        assert!(json["message"].is_string());
    }
}
