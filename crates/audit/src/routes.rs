use access::{Actor, Role};
use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
};
use chrono::{DateTime, Utc};
use platform::{ApiError, App};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{Action, Entry, Logged, recent, record};

const DEFAULT_LIMIT: i64 = 20;
const MAX_LIMIT: i64 = 100;

#[derive(Deserialize)]
struct Paging {
    limit: Option<i64>,
    after: Option<String>,
}

#[derive(Serialize)]
struct HistoryEntry {
    id: Uuid,
    at: DateTime<Utc>,
    actor_id: Uuid,
    action: String,
    part: String,
    record_id: Uuid,
    patient_id: Option<Uuid>,
    fields: Vec<String>,
    emergency: bool,
}

#[derive(Serialize)]
struct Page {
    items: Vec<HistoryEntry>,
    next: Option<String>,
}

impl From<Logged> for HistoryEntry {
    fn from(entry: Logged) -> Self {
        HistoryEntry {
            id: entry.id,
            at: entry.at,
            actor_id: entry.person,
            action: entry.action,
            part: entry.part,
            record_id: entry.record,
            patient_id: entry.patient,
            fields: entry.fields,
            emergency: entry.emergency,
        }
    }
}

enum Refusal {
    Denied,
    Unreadable,
    Failed(ApiError),
}

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        match self {
            Refusal::Denied => access::Denied.into_response(),
            Refusal::Unreadable => StatusCode::BAD_REQUEST.into_response(),
            Refusal::Failed(error) => error.into_response(),
        }
    }
}

pub fn router() -> Router<App> {
    Router::new().route("/history/records/{record_id}", get(list))
}

async fn list(
    State(app): State<App>,
    actor: Actor,
    Path(subject): Path<Uuid>,
    Query(paging): Query<Paging>,
) -> Result<Json<Page>, Refusal> {
    if !matches!(actor.role, Role::Nurse | Role::Doctor | Role::Admin) {
        return Err(Refusal::Denied);
    }
    let after = match paging.after.as_deref() {
        Some(cursor) => Some(cursor.parse::<i64>().map_err(|_| Refusal::Unreadable)?),
        None => None,
    };
    let limit = paging.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let mut tx = app
        .db
        .begin()
        .await
        .map_err(|e| Refusal::Failed(e.into()))?;
    let mut found = recent(&mut *tx, subject, after, limit + 1)
        .await
        .map_err(|e| Refusal::Failed(e.into()))?;
    let more = found.len() as i64 > limit;
    found.truncate(limit as usize);
    let next = if more {
        found.last().map(|entry| entry.position.to_string())
    } else {
        None
    };
    record(
        &mut tx,
        Entry {
            actor: &actor,
            action: Action::Viewed,
            part: "history",
            record: subject,
            patient: None,
            fields: &[],
            reason: None,
        },
    )
    .await
    .map_err(|e| Refusal::Failed(e.into()))?;
    tx.commit().await.map_err(|e| Refusal::Failed(e.into()))?;
    Ok(Json(Page {
        items: found.into_iter().map(HistoryEntry::from).collect(),
        next,
    }))
}
