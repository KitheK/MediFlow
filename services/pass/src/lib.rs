use axum::{Router, http::StatusCode};
use platform::App;
use sqlx::migrate::Migrator;

pub static MIGRATOR: Migrator = sqlx::migrate!();

pub fn router(app: App) -> Router {
    access::protect(Router::new().fallback(StatusCode::NOT_IMPLEMENTED), app)
}
