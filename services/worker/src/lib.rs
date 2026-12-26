use core_service::MODULES;
use platform::{App, Event};
use sqlx::migrate::Migrator;

pub static MIGRATOR: Migrator = sqlx::migrate!();

pub async fn deliver(app: &App, event: &Event) -> Vec<(&'static str, anyhow::Result<()>)> {
    let mut results = Vec::with_capacity(MODULES.len());
    for module in MODULES {
        results.push((module.name, (module.on_event)(app, event).await));
    }
    results
}
