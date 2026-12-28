use opentelemetry_sdk::trace::SdkTracerProvider;
use tracing::Subscriber;
use tracing_subscriber::{
    EnvFilter, Layer, filter::LevelFilter, filter::filter_fn, fmt::MakeWriter,
    layer::SubscriberExt, util::SubscriberInitExt,
};

use crate::traces;

pub fn subscriber<W>(writer: W) -> impl Subscriber + Send + Sync
where
    W: for<'a> MakeWriter<'a> + Send + Sync + 'static,
{
    build(writer, None)
}

pub fn subscriber_with_traces<W>(
    writer: W,
    provider: &SdkTracerProvider,
) -> impl Subscriber + Send + Sync
where
    W: for<'a> MakeWriter<'a> + Send + Sync + 'static,
{
    build(writer, Some(provider))
}

fn build<W>(writer: W, provider: Option<&SdkTracerProvider>) -> impl Subscriber + Send + Sync
where
    W: for<'a> MakeWriter<'a> + Send + Sync + 'static,
{
    let filter = EnvFilter::builder()
        .with_default_directive(LevelFilter::INFO.into())
        .from_env_lossy();
    let logs = tracing_subscriber::fmt::layer()
        .json()
        .with_writer(writer)
        .with_filter(filter);
    let traces = provider.map(|provider| {
        traces::layer(provider).with_filter(filter_fn(|metadata| {
            metadata.is_span() && metadata.target() == traces::REQUEST_TARGET
        }))
    });
    tracing_subscriber::registry().with(logs).with(traces)
}

pub fn start_logs(service: &'static str) -> anyhow::Result<()> {
    match traces::provider_from_env()? {
        Some(provider) => subscriber_with_traces(std::io::stdout, &provider).try_init(),
        None => subscriber(std::io::stdout).try_init(),
    }
    .map_err(|error| anyhow::anyhow!(error))?;
    tracing::info!(service, "starting");
    Ok(())
}
