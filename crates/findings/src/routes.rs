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
use sqlx::PgTransaction;
use uuid::Uuid;

use crate::model::{Change, Entry, KINDS, New, Problems};
use crate::store;

#[derive(Debug)]
pub enum Refusal {
    Denied,
    NotFound,
    Withdrawn,
    Invalid(Problems),
    Failed(ApiError),
}

const WITHDRAWN: (&str, &str) = (
    "entry_withdrawn",
    "This entry was withdrawn and can't be changed.",
);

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
            Refusal::Withdrawn => {
                let (code, message) = WITHDRAWN;
                let body = json!({ "code": code, "message": message });
                (StatusCode::CONFLICT, Json(body)).into_response()
            }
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
    KINDS.into_iter().fold(Router::new(), |all, kind| {
        let list =
            move |app: State<App>, actor: Actor, patient: Path<String>, paging: Query<Paging>| {
                list(kind, app, actor, patient, paging)
            };
        let add = move |app: State<App>, actor: Actor, patient: Path<String>, body: Bytes| {
            add(kind, app, actor, patient, body)
        };
        let address = format!("/patients/{{patient_id}}/clinical/{kind}");
        let one = move |app: State<App>, actor: Actor, path: Path<(String, String)>| {
            open(kind, app, actor, path)
        };
        let edit = move |app: State<App>,
                         actor: Actor,
                         path: Path<(String, String)>,
                         body: Bytes| { change(kind, app, actor, path, body) };
        all.route(&address, get(list).post(add))
            .route(&format!("{address}/{{entry_id}}"), get(one).patch(edit))
    })
}

fn id(text: &str) -> Result<Uuid, Refusal> {
    text.parse().map_err(|_| Refusal::NotFound)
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
    kind: &'static str,
    State(app): State<App>,
    actor: Actor,
    Path(patient): Path<String>,
    Query(paging): Query<Paging>,
) -> Result<Json<Value>, Refusal> {
    access::allow(&actor, "list_clinical_entries", None).map_err(|_| Refusal::Denied)?;
    let patient = id(&patient)?;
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
    let next = items.last().filter(|_| more).map(|e| e.id.to_string());
    for entry in &items {
        audit::record(&mut tx, logged(&actor, Action::Viewed, entry)).await?;
    }
    tx.commit().await?;
    let items: Vec<Value> = items.iter().map(Entry::json).collect();
    Ok(Json(json!({ "items": items, "next": next })))
}

async fn add(
    kind: &'static str,
    State(app): State<App>,
    actor: Actor,
    Path(patient): Path<String>,
    body: Bytes,
) -> Result<(StatusCode, Json<Value>), Refusal> {
    access::allow(&actor, "add_clinical_entry", None).map_err(|_| Refusal::Denied)?;
    let patient = id(&patient)?;
    let Ok(new) = serde_json::from_slice::<New>(&body) else {
        return Err(Refusal::Invalid(vec![("body", "invalid")]));
    };
    let problems = new.check(kind, None);
    if !problems.is_empty() {
        return Err(Refusal::Invalid(problems));
    }
    let mut tx = app.db.begin().await?;
    if !store::patient_exists(&mut tx, patient).await? {
        return Err(Refusal::NotFound);
    }
    link_request(&mut tx, &actor, patient, &new, None).await?;
    let entry = store::insert(&mut tx, patient, kind, &new, actor.person).await?;
    store::keep_version(&mut tx, entry.id, actor.person).await?;
    audit::record(&mut tx, logged(&actor, Action::Created, &entry)).await?;
    store::announce(&mut tx, actor.person, &entry).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(entry.json())))
}

async fn link_request(
    tx: &mut PgTransaction<'_>,
    actor: &Actor,
    patient: Uuid,
    new: &New,
    stored: Option<Uuid>,
) -> Result<(), Refusal> {
    let Some(request) = new.link().filter(|request| Some(*request) != stored) else {
        return Ok(());
    };
    let found = store::find_locked(tx, patient, "test_request", request).await?;
    let Some(found) = found.filter(|found| found.status != "entered_in_error") else {
        return Err(Refusal::Invalid(vec![("request_id", "invalid")]));
    };
    if found.status == "active" {
        let closed = store::resolve(tx, request).await?;
        store::keep_version(tx, request, actor.person).await?;
        let mut note = logged(actor, Action::Changed, &closed);
        note.fields = &["status"];
        audit::record(tx, note).await?;
        store::announce(tx, actor.person, &closed).await?;
    }
    Ok(())
}

async fn open(
    kind: &'static str,
    State(app): State<App>,
    actor: Actor,
    Path((patient, entry)): Path<(String, String)>,
) -> Result<Json<Value>, Refusal> {
    access::allow(&actor, "get_clinical_entry", None).map_err(|_| Refusal::Denied)?;
    let (patient, entry) = (id(&patient)?, id(&entry)?);
    let mut tx = app.db.begin().await?;
    let found = store::find(&mut tx, patient, kind, entry)
        .await?
        .ok_or(Refusal::NotFound)?;
    audit::record(&mut tx, logged(&actor, Action::Viewed, &found)).await?;
    tx.commit().await?;
    Ok(Json(found.json()))
}

async fn change(
    kind: &'static str,
    State(app): State<App>,
    actor: Actor,
    Path((patient, entry)): Path<(String, String)>,
    body: Bytes,
) -> Result<Json<Value>, Refusal> {
    access::allow(&actor, "change_clinical_entry", None).map_err(|_| Refusal::Denied)?;
    let (patient, entry) = (id(&patient)?, id(&entry)?);
    let Ok(change) = serde_json::from_slice::<Change>(&body) else {
        return Err(Refusal::Invalid(vec![("body", "invalid")]));
    };
    let sent = change.version;
    let mut tx = app.db.begin().await?;
    let stored = store::find_locked(&mut tx, patient, kind, entry)
        .await?
        .ok_or(Refusal::NotFound)?;
    if stored.version != sent {
        return Err(Refusal::Failed(ApiError::Conflict));
    }
    if stored.status == "entered_in_error" {
        return Err(Refusal::Withdrawn);
    }
    let merged = change.merge(&stored);
    let problems = merged.check(kind, Some(&stored.status));
    if !problems.is_empty() {
        return Err(Refusal::Invalid(problems));
    }
    let fields = stored.differs(&merged);
    if fields.is_empty() {
        audit::record(&mut tx, logged(&actor, Action::Viewed, &stored)).await?;
        tx.commit().await?;
        return Ok(Json(stored.json()));
    }
    link_request(&mut tx, &actor, patient, &merged, stored.request_id).await?;
    let saved = store::update(&mut tx, entry, &merged).await?;
    store::keep_version(&mut tx, entry, actor.person).await?;
    let mut note = logged(&actor, Action::Changed, &saved);
    note.fields = &fields;
    audit::record(&mut tx, note).await?;
    store::announce(&mut tx, actor.person, &saved).await?;
    tx.commit().await?;
    Ok(Json(saved.json()))
}
