use axum::{Router, http::StatusCode, routing::any};
use platform::App;

pub fn router() -> Router<App> {
    Router::new().route("/exchange", any(StatusCode::NOT_IMPLEMENTED))
}
