use tracing_subscriber::{EnvFilter, filter::LevelFilter};

pub fn start_logs(service: &'static str) -> anyhow::Result<()> {
    let filter = EnvFilter::builder()
        .with_default_directive(LevelFilter::INFO.into())
        .from_env_lossy();
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(filter)
        .try_init()
        .map_err(anyhow::Error::from_boxed)?;
    tracing::info!(service, "starting");
    Ok(())
}
