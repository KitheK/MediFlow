use std::{env, time::Duration};

use axum::{Router, http::StatusCode};
use core_service::MODULES;
use platform::{App, Settings};
use worker::National;

async fn run(app: App, national: Option<National>) {
    loop {
        if let Err(error) = worker::pump(&app, MODULES, national.as_ref(), 100).await {
            tracing::warn!(error = %format!("{error:#}"), "an event was not delivered");
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    platform::start_logs("worker")?;
    let settings = Settings::from_env()?;
    let app = App::connect(&settings).await?;
    worker::MIGRATOR.run(&app.db).await?;
    let national = env::var("NATIONAL_URL")
        .ok()
        .filter(|url| !url.is_empty())
        .map(|url| National::new(&url))
        .transpose()?;
    tokio::spawn(run(app, national));
    let router = Router::new().fallback(StatusCode::NOT_IMPLEMENTED);
    platform::serve(settings.listen, router).await
}
