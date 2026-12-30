use std::sync::Arc;

use axum::{
    Router,
    extract::{FromRequestParts, Request, State},
    http::{StatusCode, header::AUTHORIZATION, request::Parts},
    middleware::{Next, from_fn_with_state},
    response::Response,
};
use platform::{App, SignIn};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::token::{Identity, NoKeys, Tokens};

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
    protect_with(routes, app, platform::sign_in_from_env().ok())
}

pub fn protect_with(routes: Router<App>, app: App, sign_in: Option<SignIn>) -> Router {
    let tokens = Arc::new(Tokens::new(sign_in));
    routes
        .layer(from_fn_with_state(tokens, identify))
        .with_state(app)
}

async fn identify(
    State(tokens): State<Arc<Tokens>>,
    mut request: Request,
    next: Next,
) -> Response {
    let token = request
        .headers()
        .get(AUTHORIZATION)
        .and_then(|value| value.to_str().ok()?.split_once(' '))
        .filter(|(scheme, _)| scheme.eq_ignore_ascii_case("bearer"))
        .map(|(_, token)| token.to_owned());
    if let Some(token) = token {
        match tokens.read(&token).await {
            Ok(Some(Identity::Person(actor))) => {
                request.extensions_mut().insert(actor);
            }
            Ok(Some(Identity::Service(service))) => {
                request.extensions_mut().insert(service);
            }
            Ok(None) => {}
            Err(no_keys) => {
                request.extensions_mut().insert(no_keys);
            }
        }
    }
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
    let missing = match parts.extensions.get::<NoKeys>() {
        Some(_) => StatusCode::SERVICE_UNAVAILABLE,
        None => StatusCode::UNAUTHORIZED,
    };
    parts.extensions.get().cloned().ok_or(missing)
}
