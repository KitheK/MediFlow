use axum::{
    Router,
    extract::{FromRequestParts, Request, State},
    http::{StatusCode, request::Parts},
    middleware::{Next, from_fn_with_state},
    response::Response,
};
use platform::App;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Patient,
    Nurse,
    Doctor,
    Manager,
    Analyst,
    Viewer,
    Admin,
}

#[derive(Clone)]
pub struct Actor {
    pub person: Uuid,
    pub role: Role,
    pub hospital: Option<Uuid>,
    pub emergency_reason: Option<String>,
}

#[derive(Clone)]
pub struct Service {
    pub name: String,
}

pub fn protect(routes: Router<App>, app: App) -> Router {
    routes
        .layer(from_fn_with_state(app.clone(), identify))
        .with_state(app)
}

pub async fn identify(State(_app): State<App>, request: Request, next: Next) -> Response {
    next.run(request).await
}

impl FromRequestParts<App> for Actor {
    type Rejection = StatusCode;

    async fn from_request_parts(parts: &mut Parts, _app: &App) -> Result<Self, StatusCode> {
        identified(parts)
    }
}

impl FromRequestParts<App> for Service {
    type Rejection = StatusCode;

    async fn from_request_parts(parts: &mut Parts, _app: &App) -> Result<Self, StatusCode> {
        identified(parts)
    }
}

fn identified<T: Clone + Send + Sync + 'static>(parts: &Parts) -> Result<T, StatusCode> {
    parts
        .extensions
        .get()
        .cloned()
        .ok_or(StatusCode::UNAUTHORIZED)
}
