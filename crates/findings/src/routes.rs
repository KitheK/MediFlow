use access::{Actor, Denied};
use audit::{Action, Entry as Logged};
use axum::{
    Json, Router,
    body::Bytes,
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
};
use platform::{ApiError, App};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::model::{Entry, KINDS, New, Problems};
use crate::store;

#[derive(Debug)]
pub enum Refusal {
    Denied,
    NotFound,
    Invalid(Problems),
    Failed(ApiError),
}

impl From<sqlx::Error> for Refusal {
    fn from(error: sqlx::Error) -> Refusal {
        Refusal::Failed(error.into())
    }
}

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        match self {
            Refusal::Denied => Denied.into_response(),
            Refusal::NotFound => ApiError::NotFound.into_response(),
            Refusal::Failed(error) => error.into_response(),
            Refusal::Invalid(problems) => {
                let fields: Vec<_> = problems
                    .into_iter()
                    .map(|(field, code)| json!({ "field": field, "code": code }))
                    .collect();
                let body = json!({ "code": "invalid", "message": "Check the marked fields.", "fields": fields });
                (StatusCode::UNPROCESSABLE_ENTITY, Json(body)).into_response()
            }
        }
    }
}

pub fn router() -> Router<App> {
    Router::new().route(
        "/patients/{patient_id}/clinical/{kind}",
        get(list).post(add),
    )
}

fn id(text: &str) -> Result<Uuid, Refusal> {
    text.parse().map_err(|_| Refusal::NotFound)
}

fn kind(text: &str) -> Result<&'static str, Refusal> {
    KINDS
        .into_iter()
        .find(|known| *known == text)
        .ok_or(Refusal::NotFound)
}

fn logged<'a>(actor: &'a Actor, action: Action, entry: &Entry) -> Logged<'a> {
    Logged {
        actor,
        action,
        part: "findings",
        record: entry.id,
        patient: Some(entry.patient_id),
        fields: &[],
        reason: None,
    }
}

#[derive(serde::Deserialize)]
struct Paging {
    limit: Option<i64>,
    after: Option<String>,
}

async fn list(
    State(app): State<App>,
    actor: Actor,
    Path((patient, kind_word)): Path<(String, String)>,
    Query(paging): Query<Paging>,
) -> Result<Json<Value>, Refusal> {
    access::allow(&actor, "list_clinical_entries", None).map_err(|_| Refusal::Denied)?;
    let (patient, kind) = (id(&patient)?, kind(&kind_word)?);
    let after = paging
        .after
        .map(|cursor| cursor.parse::<Uuid>())
        .transpose()
        .map_err(|_| Refusal::Failed(ApiError::BadRequest))?;
    let limit = paging.limit.unwrap_or(20).clamp(1, 100);
    let mut tx = app.db.begin().await?;
    if !store::patient_exists(&mut tx, patient).await? {
        return Err(Refusal::NotFound);
    }
    let mut items = store::list(&mut tx, patient, kind, after, limit + 1).await?;
    let more = items.len() as i64 > limit;
    items.truncate(limit as usize);
    let next = more
        .then(|| items.last().map(|last| last.id.to_string()))
        .flatten();
    for entry in &items {
        audit::record(&mut tx, logged(&actor, Action::Viewed, entry)).await?;
    }
    tx.commit().await?;
    let items: Vec<Value> = items.iter().map(Entry::json).collect();
    Ok(Json(json!({ "items": items, "next": next })))
}

async fn add(
    State(app): State<App>,
    actor: Actor,
    Path((patient, kind_word)): Path<(String, String)>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), Refusal> {
    access::allow(&actor, "add_clinical_entry", None).map_err(|_| Refusal::Denied)?;
    let (patient, kind) = (id(&patient)?, kind(&kind_word)?);
    let Ok(new) = serde_json::from_slice::<New>(&body) else {
        return Err(Refusal::Invalid(vec![("body", "invalid")]));
    };
    let problems = new.check(kind);
    if !problems.is_empty() {
        return Err(Refusal::Invalid(problems));
    }
    let mut tx = app.db.begin().await?;
    if !store::patient_exists(&mut tx, patient).await? {
        return Err(Refusal::NotFound);
    }
    let entry = store::insert(&mut tx, patient, kind, &new, actor.person).await?;
    audit::record(&mut tx, logged(&actor, Action::Created, &entry)).await?;
    store::announce(&mut tx, "finding.added", &entry).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(entry.json())))
}
