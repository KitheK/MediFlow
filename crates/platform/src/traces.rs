use opentelemetry::trace::TracerProvider;
use opentelemetry_otlp::SpanExporter;
use opentelemetry_sdk::trace::{SdkTracer, SdkTracerProvider};
use tracing::Subscriber;
use tracing_opentelemetry::OpenTelemetryLayer;
use tracing_subscriber::registry::LookupSpan;

pub const REQUEST_TARGET: &str = "platform::server";

const ENDPOINT: &str = "OTEL_EXPORTER_OTLP_ENDPOINT";

pub fn layer<S>(provider: &SdkTracerProvider) -> OpenTelemetryLayer<S, SdkTracer>
where
    S: Subscriber + for<'a> LookupSpan<'a>,
{
    tracing_opentelemetry::layer()
        .with_tracer(provider.tracer("mediflow"))
        .with_location(false)
        .with_threads(false)
        .with_level(false)
        .with_target(false)
        .with_tracked_inactivity(false)
}

pub fn provider_from_env() -> anyhow::Result<Option<SdkTracerProvider>> {
    match std::env::var(ENDPOINT) {
        Ok(endpoint) if !endpoint.is_empty() => {
            let exporter = SpanExporter::builder().with_http().build()?;
            Ok(Some(
                SdkTracerProvider::builder()
                    .with_batch_exporter(exporter)
                    .build(),
            ))
        }
        _ => Ok(None),
    }
}
