use axum::{Router, body::Bytes, routing::post};
use opentelemetry_sdk::trace::{InMemorySpanExporter, SdkTracerProvider};
use platform::{Limits, serve_until, subscriber_with_traces};
use tokio::{net::TcpListener, sync::oneshot};

#[tokio::test]
async fn an_exported_span_carries_the_method_and_route_pattern_and_no_name() {
    let exporter = InMemorySpanExporter::default();
    let provider = SdkTracerProvider::builder()
        .with_simple_exporter(exporter.clone())
        .build();
    tracing::subscriber::set_global_default(subscriber_with_traces(std::io::sink, &provider))
        .unwrap();

    let router = Router::new().route(
        "/people/{person_id}",
        post(|body: Bytes| async move {
            tracing::info!(note = "Amara Okafor", "saved Amara Okafor");
            let _ = body;
            "fine"
        }),
    );
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let (stop, stopped) = oneshot::channel();
    let done = tokio::spawn(serve_until(listener, router, Limits::default(), async {
        let _ = stopped.await;
    }));

    let client = reqwest::Client::new();
    let response = client
        .post(format!("{url}/lost/Amara%20Okafor?name=Amara"))
        .header("x-patient", "Amara Okafor")
        .body(r#"{"name":"Amara Okafor","diagnosis":"asthma"}"#)
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 404);
    let response = client
        .post(format!("{url}/people/7?name=Amara"))
        .header("x-patient", "Amara Okafor")
        .body(r#"{"name":"Amara Okafor","diagnosis":"asthma"}"#)
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    let _ = stop.send(());
    done.await.unwrap().unwrap();
    provider.force_flush().unwrap();

    let spans = exporter.get_finished_spans().unwrap();
    assert_eq!(spans.len(), 2, "{spans:?}");
    let mut seen = Vec::new();
    for span in &spans {
        assert!(span.events.events.is_empty(), "{span:?}");
        for attribute in &span.attributes {
            let key = attribute.key.as_str();
            if key.starts_with("otel.") {
                continue;
            }
            seen.push((key.to_string(), attribute.value.to_string()));
        }
    }
    seen.sort();
    assert_eq!(
        seen,
        [
            ("method".to_string(), "POST".to_string()),
            ("method".to_string(), "POST".to_string()),
            ("path".to_string(), "/people/{person_id}".to_string()),
            ("path".to_string(), "no such address".to_string()),
        ]
    );
    let everything = format!("{spans:?}");
    for secret in ["Amara", "Okafor", "asthma"] {
        assert!(!everything.contains(secret), "{secret} reached a span");
    }
}
