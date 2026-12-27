use axum::{Router, http::StatusCode};
use platform::{App, Settings};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    platform::start_logs("worker")?;
    let settings = Settings::from_env()?;
    let app = App::connect(&settings).await?;
    worker::MIGRATOR.run(&app.db).await?;
    tracing::warn!("events are saved but not delivered yet");
    let router = Router::new().fallback(StatusCode::NOT_IMPLEMENTED);
    platform::serve(settings.listen, router).await
}
