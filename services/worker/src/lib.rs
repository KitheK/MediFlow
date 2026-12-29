pub mod chain;
mod delivery;
pub mod seal;

use core_service::{MODULES, Module};
use platform::{App, Event};
use sqlx::migrate::Migrator;

pub use delivery::{National, pump};

pub static MIGRATOR: Migrator = sqlx::migrate!();

pub type Delivered = Vec<(&'static str, anyhow::Result<()>)>;

pub async fn deliver(app: &App, event: &Event) -> Delivered {
    deliver_to(MODULES, app, event).await
}

pub async fn deliver_to(modules: &[Module], app: &App, event: &Event) -> Delivered {
    let mut results = Vec::with_capacity(modules.len());
    for module in modules {
        results.push((module.name, (module.on_event)(app, event).await));
    }
    results
}
