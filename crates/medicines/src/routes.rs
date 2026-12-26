use axum::{Router, http::StatusCode, routing::any};
use platform::App;

pub fn router() -> Router<App> {
    Router::new().route("/medicines", any(StatusCode::NOT_IMPLEMENTED))
}
