use access::{Actor, Service};
use audit::Action;
use axum::{
    Extension, Json, Router,
    body::Bytes,
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::post,
};
use platform::{ApiError, App};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

use crate::{
    decide::{self, Decide, Proposal, Refusal},
    index::{self, Incoming},
    matches,
    regions::{Regions, Unreachable},
};

pub fn routes() -> Router<App> {
    Router::new()
        .route("/internal/events", post(receive))
        .route("/matches", axum::routing::get(list))
        .route("/matches/{match_id}/decision", post(decision))
}

#[derive(Deserialize)]
struct Paging {
    status: Option<String>,
    limit: Option<i64>,
    after: Option<String>,
}

#[derive(Serialize)]
struct Page {
    items: Vec<Proposal>,
    next: Option<String>,
}

async fn list(
    State(app): State<App>,
    actor: Actor,
    Query(paging): Query<Paging>,
) -> Result<Json<Page>, Response> {
    access::allow(&actor, "list_match_proposals", None)
        .map_err(|_| StatusCode::FORBIDDEN.into_response())?;
    let bad = || ApiError::BadRequest.into_response();
    let after = match paging.after {
        Some(cursor) => Some(cursor.parse::<i64>().map_err(|_| bad())?),
        None => None,
    };
    if paging
        .status
        .as_deref()
        .is_some_and(|s| !["proposed", "joined", "rejected", "undone"].contains(&s))
    {
        return Err(bad());
    }
    let limit = paging.limit.unwrap_or(20).clamp(1, 100);
    let failed = |error: sqlx::Error| ApiError::from(error).into_response();
    let mut tx = app.db.begin().await.map_err(failed)?;
    let mut items = decide::list(&mut tx, paging.status.as_deref(), after, limit + 1)
        .await
        .map_err(failed)?;
    let more = items.len() as i64 > limit;
    items.truncate(limit as usize);
    let next = more
        .then(|| items.last().map(|last| last.seq.to_string()))
        .flatten();
    for item in &items {
        let seen = matches::log_as(
            &mut tx,
            &actor,
            Action::Viewed,
            "match",
            item.id,
            item.first_patient_id,
            &[],
        );
        seen.await.map_err(failed)?;
    }
    tx.commit().await.map_err(failed)?;
    Ok(Json(Page { items, next }))
}

fn conflict(code: &str, message: &str) -> Response {
    let body = json!({ "code": code, "message": message });
    (StatusCode::CONFLICT, Json(body)).into_response()
}

async fn decision(
    State(app): State<App>,
    actor: Actor,
    Path(match_id): Path<String>,
    body: Bytes,
) -> Result<Json<Proposal>, Response> {
    access::allow(&actor, "decide_match", None)
        .map_err(|_| StatusCode::FORBIDDEN.into_response())?;
    let id = match_id
        .parse::<Uuid>()
        .map_err(|_| ApiError::NotFound.into_response())?;
    let sent: Decide = serde_json::from_slice(&body)
        .map_err(|_| StatusCode::UNPROCESSABLE_ENTITY.into_response())?;
    match decide::decide(&app.db, &actor, id, &sent).await {
        Ok(proposal) => Ok(Json(proposal)),
        Err(Refusal::NotFound) => Err(ApiError::NotFound.into_response()),
        Err(Refusal::Outdated) => Err(conflict(
            "outdated_version",
            "The match changed. Open it again.",
        )),
        Err(Refusal::Wrong) => Err(conflict(
            "step_refused",
            "That decision does not fit this match.",
        )),
        Err(Refusal::Failed(error)) => Err(ApiError::from(error).into_response()),
    }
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
