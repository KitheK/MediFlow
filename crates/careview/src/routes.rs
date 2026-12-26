use axum::{Router, http::StatusCode, routing::any};
use platform::App;

pub fn router() -> Router<App> {
    Router::new().route("/careview", any(StatusCode::NOT_IMPLEMENTED))
}
