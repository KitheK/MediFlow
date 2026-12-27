use axum::{Router, http::StatusCode, routing::any};
use platform::App;

pub fn router() -> Router<App> {
    Router::new().route("/patients", any(StatusCode::NOT_IMPLEMENTED))
}
