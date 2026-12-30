use std::{env, time::Duration};

use axum::{Router, http::StatusCode};
use core_service::MODULES;
use platform::{App, Settings};
use worker::{National, seal::Store};

async fn run(app: App, national: Option<National>) {
    loop {
        if let Err(error) = worker::pump(&app, MODULES, national.as_ref(), 100).await {
            tracing::warn!(error = %format!("{error:#}"), "an event was not delivered");
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
}

async fn keep(app: App, store: Option<Store>) {
    loop {
        let yesterday = chrono::Utc::now().date_naive().pred_opt();
        let outcome = async {
            worker::chain::extend_all(&app.db).await?;
            if let (Some(store), Some(day)) = (&store, yesterday) {
                worker::seal::seal_missing(&app.db, store, day).await?;
            }
            anyhow::Ok(())
        };
        if let Err(error) = outcome.await {
            tracing::warn!(error = %format!("{error:#}"), "the history was not sealed");
        }
        tokio::time::sleep(Duration::from_secs(60)).await;
    }
}

async fn check(app: &App) -> anyhow::Result<()> {
    let entries = worker::chain::check(&app.db).await?;
    let seals = match Store::from_env()? {
        Some(store) => worker::seal::check_seals(&app.db, &store).await?,
        None => 0,
    };
    println!("{entries} entries and {seals} seals are intact");
    Ok(())
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    platform::start_logs("worker")?;
    let settings = Settings::from_env()?;
    let app = App::connect(&settings).await?;
    worker::MIGRATOR.run(&app.db).await?;
    if env::args().nth(1).is_some_and(|word| word == "check") {
        return check(&app).await;
    }
    let store = Store::from_env()?;
    if store.is_none() {
        tracing::warn!("the history is chained but not sealed, SEAL_BUCKET is not set");
    }
    tokio::spawn(keep(app.clone(), store));
    let national = env::var("NATIONAL_URL")
        .ok()
        .filter(|url| !url.is_empty())
        .map(|url| National::new(&url))
        .transpose()?;
    if env::var("DELIVER_EVENTS").is_ok_and(|value| value == "1") {
        tokio::spawn(run(app, national));
    } else {
        tracing::warn!("events are saved but not sent, DELIVER_EVENTS is not 1");
    }
    let router = Router::new().fallback(StatusCode::NOT_IMPLEMENTED);
    platform::serve(settings.listen, router).await
}
