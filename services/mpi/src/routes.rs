use access::Service;
use axum::{
    Extension, Router,
    body::Bytes,
    extract::State,
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::post,
};
use platform::{ApiError, App};

use crate::{
    index::{self, Incoming},
    regions::{Regions, Unreachable},
};

pub fn routes() -> Router<App> {
    Router::new().route("/internal/events", post(receive))
}

async fn receive(
    State(app): State<App>,
    Extension(regions): Extension<Regions>,
    service: Service,
    body: Bytes,
) -> Result<StatusCode, Response> {
    access::allow_service(&service, "receive_event")
        .map_err(|_| StatusCode::FORBIDDEN.into_response())?;
    let incoming: Incoming = serde_json::from_slice(&body)
        .map_err(|_| StatusCode::UNPROCESSABLE_ENTITY.into_response())?;
    match index::take_in(&app.db, &regions, &incoming).await {
        Ok(()) => Ok(StatusCode::NO_CONTENT),
        Err(error) if error.is::<Unreachable>() => Err(StatusCode::BAD_GATEWAY.into_response()),
        Err(error) => Err(ApiError::from(error).into_response()),
    }
}
