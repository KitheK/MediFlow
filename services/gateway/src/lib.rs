use axum::{Router, http::StatusCode};

pub fn router() -> Router {
    Router::new().fallback(StatusCode::NOT_IMPLEMENTED)
}
