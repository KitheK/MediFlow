use axum::{Router, extract::State, http::StatusCode, routing::get};
use sqlx::PgPool;

pub fn live() -> Router {
    Router::new().route("/health/live", get(|| async { StatusCode::OK }))
}

pub fn ready(db: PgPool) -> Router {
    Router::new()
        .route("/health/ready", get(database_answers))
        .with_state(db)
}

async fn database_answers(State(db): State<PgPool>) -> StatusCode {
    match sqlx::query("select 1").execute(&db).await {
        Ok(_) => StatusCode::OK,
        Err(_) => StatusCode::SERVICE_UNAVAILABLE,
    }
}
