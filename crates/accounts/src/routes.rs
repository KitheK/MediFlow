use axum::{Router, http::StatusCode, routing::any};
use platform::App;

pub fn router() -> Router<App> {
    Router::new().route("/accounts", any(StatusCode::NOT_IMPLEMENTED))
}
