mod index;
mod matches;
mod regions;
mod routes;

use axum::{Extension, Router};
use platform::App;
use sqlx::migrate::Migrator;

pub use regions::Regions;

pub static MIGRATOR: Migrator = sqlx::migrate!();
pub use routes::routes;

pub fn router(app: App) -> Router {
    access::protect(routes().layer(Extension(Regions::from_env())), app)
}
