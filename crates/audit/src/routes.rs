use access::Actor;
use axum::{
    Json, Router,
    extract::{Path, Query, State},
    response::{IntoResponse, Response},
    routing::get,
};
use platform::{ApiError, App};
use serde::Deserialize;
use uuid::Uuid;

use crate::{Action, Entry, Logged, recent, record};

const DEFAULT_LIMIT: i64 = 50;

#[derive(Deserialize)]
struct Paging {
    limit: Option<i64>,
}

enum Refusal {
    Denied,
    Failed(ApiError),
}

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        match self {
            Refusal::Denied => access::Denied.into_response(),
            Refusal::Failed(error) => error.into_response(),
        }
    }
}

pub fn router() -> Router<App> {
    Router::new().route("/audit/{record}", get(list))
}

async fn list(
    State(app): State<App>,
    actor: Actor,
    Path(subject): Path<Uuid>,
    Query(paging): Query<Paging>,
) -> Result<Json<Vec<Logged>>, Refusal> {
    access::allow(&actor, "audit.list", actor.hospital).map_err(|_| Refusal::Denied)?;
    let mut tx = app
        .db
        .begin()
        .await
        .map_err(|e| Refusal::Failed(e.into()))?;
    let entries = recent(&mut *tx, subject, paging.limit.unwrap_or(DEFAULT_LIMIT))
        .await
        .map_err(|e| Refusal::Failed(e.into()))?;
    record(
        &mut tx,
        Entry {
            actor: &actor,
            action: Action::Viewed,
            part: "audit",
            record: subject,
            patient: None,
            fields: &[],
            reason: None,
        },
    )
    .await
    .map_err(|e| Refusal::Failed(e.into()))?;
    tx.commit().await.map_err(|e| Refusal::Failed(e.into()))?;
    Ok(Json(entries))
}
