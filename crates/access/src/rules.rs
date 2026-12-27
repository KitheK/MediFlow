use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
};
use uuid::Uuid;

use crate::{Actor, Service};

#[derive(Debug)]
pub struct Denied;

impl IntoResponse for Denied {
    fn into_response(self) -> Response {
        StatusCode::FORBIDDEN.into_response()
    }
}

pub fn allow(
    _actor: &Actor,
    _operation: &'static str,
    _hospital: Option<Uuid>,
) -> Result<(), Denied> {
    Err(Denied)
}

pub fn allow_service(_service: &Service, _operation: &'static str) -> Result<(), Denied> {
    Err(Denied)
}
