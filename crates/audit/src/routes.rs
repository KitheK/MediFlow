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
use sqlx::PgPool;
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
pub struct HistoryEntry {
    pub id: Uuid,
    pub at: DateTime<Utc>,
    pub actor_id: Uuid,
    pub action: String,
    pub part: String,
    pub record_id: Uuid,
    pub patient_id: Option<Uuid>,
    pub fields: Vec<String>,
    pub emergency: bool,
}

#[derive(Serialize)]
pub struct Page {
    pub items: Vec<HistoryEntry>,
    pub next: Option<String>,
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

#[derive(Debug)]
pub enum Refusal {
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
    access::allow(&actor, "list_record_history", actor.hospital).map_err(|_| Refusal::Denied)?;
    page(
        &app.db,
        &actor,
        subject,
        paging.after.as_deref(),
        paging.limit,
    )
    .await
    .map(Json)
}

pub async fn page(
    db: &PgPool,
    actor: &Actor,
    subject: Uuid,
    after: Option<&str>,
    limit: Option<i64>,
) -> Result<Page, Refusal> {
    if !matches!(actor.role, Role::Nurse | Role::Doctor | Role::Admin) {
        return Err(Refusal::Denied);
    }
    let hospital = actor.hospital.ok_or(Refusal::Denied)?;
    let after = match after {
        Some(cursor) => Some(cursor.parse::<i64>().map_err(|_| Refusal::Unreadable)?),
        None => None,
    };
    let limit = limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT);
    let mut tx = db.begin().await.map_err(|e| Refusal::Failed(e.into()))?;
    let mut found = recent(&mut *tx, subject, hospital, after, limit + 1)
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
            actor,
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
    Ok(Page {
        items: found.into_iter().map(HistoryEntry::from).collect(),
        next,
    })
}
