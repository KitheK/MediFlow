use std::pin::Pin;

use axum::Router;
use platform::{App, Event};
use sqlx::{
    PgPool,
    migrate::{MigrateError, Migrator},
};

type Handled<'a> = Pin<Box<dyn Future<Output = anyhow::Result<()>> + Send + 'a>>;

pub struct Module {
    pub name: &'static str,
    pub router: fn() -> Router<App>,
    pub migrator: &'static Migrator,
    pub on_event: for<'a> fn(&'a App, &'a Event) -> Handled<'a>,
}

macro_rules! modules {
    ($($name:ident),* $(,)?) => {
        &[$(Module {
            name: stringify!($name),
            router: $name::router,
            migrator: &$name::MIGRATOR,
            on_event: |app, event| Box::pin($name::on_event(app, event)),
        }),*]
    };
}

pub static MODULES: &[Module] = modules![
    audit, patients, resources, accounts, medicines, findings, flow, outcomes, scheduling,
    decisions, worklist, careview, reports, exchange,
];

pub fn router(app: App) -> Router {
    let routes = MODULES
        .iter()
        .fold(Router::new(), |all, module| all.merge((module.router)()));
    access::protect(routes, app)
}

pub async fn migrate(db: &PgPool) -> Result<(), MigrateError> {
    platform::MIGRATOR.run(db).await?;
    for module in MODULES {
        module.migrator.run(db).await?;
    }
    Ok(())
}
