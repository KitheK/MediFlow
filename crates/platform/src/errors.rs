use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;

#[derive(Debug, thiserror::Error)]
pub enum ApiError {
    #[error("bad_request")]
    BadRequest,
    #[error("not_found")]
    NotFound,
    #[error("outdated_version")]
    Conflict,
    #[error("internal")]
    Internal,
}

impl ApiError {
    fn message(&self) -> &'static str {
        match self {
            ApiError::BadRequest => "The request could not be read.",
            ApiError::NotFound => "There is nothing here.",
            ApiError::Conflict => {
                "Somebody else changed this. Open it again, then make your change."
            }
            ApiError::Internal => "Something went wrong. Try again.",
        }
    }

    fn status(&self) -> StatusCode {
        match self {
            ApiError::BadRequest => StatusCode::BAD_REQUEST,
            ApiError::NotFound => StatusCode::NOT_FOUND,
            ApiError::Conflict => StatusCode::CONFLICT,
            ApiError::Internal => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            self.status(),
            Json(json!({ "code": self.to_string(), "message": self.message() })),
        )
            .into_response()
    }
}

impl From<sqlx::Error> for ApiError {
    fn from(error: sqlx::Error) -> ApiError {
        match error {
            sqlx::Error::RowNotFound => ApiError::NotFound,
            other => {
                let class = match other {
                    sqlx::Error::Database(_) => "database",
                    sqlx::Error::PoolTimedOut | sqlx::Error::PoolClosed => "pool",
                    sqlx::Error::Io(_) | sqlx::Error::Tls(_) => "connection",
                    _ => "other",
                };
                tracing::error!(class, "a database call failed");
                ApiError::Internal
            }
        }
    }
}

impl From<anyhow::Error> for ApiError {
    fn from(_: anyhow::Error) -> ApiError {
        tracing::error!("a request failed");
        ApiError::Internal
    }
}
