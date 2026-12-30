use access::{Actor, Denied, Role, Service};
use audit::{Action, Entry};
use axum::{
    Json, Router,
    body::Bytes,
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, patch, post},
};
use platform::{ApiError, App};
use serde_json::json;
use uuid::Uuid;

use crate::contacts;
use crate::model::{Archive, Change, Matching, NewPatient, Patient, Problems, Search, Summary};
use crate::store;

#[derive(Debug)]
pub enum Refusal {
    Denied,
    NotFound,
    Invalid(Problems),
    Conflict(&'static str, &'static str),
    Failed(ApiError),
}

impl From<sqlx::Error> for Refusal {
    fn from(error: sqlx::Error) -> Refusal {
        Refusal::Failed(error.into())
    }
}

impl From<Denied> for Refusal {
    fn from(_: Denied) -> Refusal {
        Refusal::Denied
    }
}

fn conflict(code: &'static str, message: &'static str) -> Response {
    (
        StatusCode::CONFLICT,
        Json(json!({ "code": code, "message": message })),
    )
        .into_response()
}

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        match self {
            Refusal::Denied => Denied.into_response(),
            Refusal::NotFound => ApiError::NotFound.into_response(),
            Refusal::Failed(error) => error.into_response(),
            Refusal::Conflict(code, message) => conflict(code, message),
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
    Router::new()
        .route("/patients", post(register))
        .route("/patients/search", post(search))
        .route("/patients/{patient_id}", get(open).patch(change))
        .route("/patients/{patient_id}/archive", post(archive))
        .route("/patients/{patient_id}/history", get(history))
        .route("/internal/patients/matching-fields", post(matching_fields))
        .route(
            "/patients/{patient_id}/contacts",
            get(contacts::list).post(contacts::add),
        )
        .route(
            "/patients/{patient_id}/contacts/{contact_id}",
            patch(contacts::change).delete(contacts::remove),
        )
}

pub fn checked(problems: Problems) -> Result<(), Refusal> {
    if problems.is_empty() {
        Ok(())
    } else {
        Err(Refusal::Invalid(problems))
    }
}

fn entry<'a>(actor: &'a Actor, action: Action, id: Uuid, fields: &'a [&'static str]) -> Entry<'a> {
    Entry {
        actor,
        action,
        part: "patients",
        record: id,
        patient: Some(id),
        fields,
        reason: None,
    }
}

const FIELDS: [&str; 11] = [
    "first_name",
    "last_name",
    "birth_date",
    "sex",
    "phone",
    "email",
    "address",
    "insurance_provider",
    "insurance_number",
    "medical_record_number",
    "confirm_duplicate",
];

const REQUIRED: [&str; 4] = ["first_name", "last_name", "birth_date", "sex"];

fn parse(body: &[u8]) -> Result<NewPatient, Refusal> {
    let Ok(value) = serde_json::from_slice::<serde_json::Value>(body) else {
        return Err(Refusal::Invalid(vec![]));
    };
    if let Ok(new) = serde_json::from_value(value.clone()) {
        return Ok(new);
    }
    let Some(sent) = value.as_object() else {
        return Err(Refusal::Invalid(vec![]));
    };
    let mut problems = Problems::new();
    for field in REQUIRED {
        if !sent.contains_key(field) {
            problems.push((field, "required"));
        }
    }
    for field in FIELDS {
        let Some(given) = sent.get(field) else {
            continue;
        };
        let mut probe = json!({
            "first_name": "a", "last_name": "a", "birth_date": "2000-01-01", "sex": "unknown"
        });
        probe[field] = given.clone();
        if serde_json::from_value::<NewPatient>(probe).is_err() {
            problems.push((field, "invalid"));
        }
    }
    Err(Refusal::Invalid(problems))
}

async fn register(
    State(app): State<App>,
    actor: Actor,
    body: Bytes,
) -> Result<(StatusCode, Json<Patient>), Refusal> {
    access::allow(&actor, "register_patient", None)?;
    let mut new = parse(&body)?;
    checked(new.check())?;
    let mut tx = app.db.begin().await?;
    store::lock_name(&mut tx, &new).await?;
    if !new.confirm_duplicate && store::has_twin(&mut tx, &new).await? {
        return Err(Refusal::Conflict(
            "possible_duplicate",
            "A patient with the same name and birth date exists. Send confirm_duplicate to register anyway.",
        ));
    }
    let patient = match store::insert(&mut tx, &new).await {
        Err(sqlx::Error::Database(error)) if error.is_unique_violation() => {
            return Err(Refusal::Invalid(vec![("medical_record_number", "taken")]));
        }
        other => other?,
    };
    audit::record(&mut tx, entry(&actor, Action::Created, patient.id, &[])).await?;
    store::announce(&mut tx, "patient.created", &patient).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(patient)))
}

async fn open(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<String>,
) -> Result<Json<Patient>, Refusal> {
    access::allow(&actor, "get_patient", None)?;
    let id = id.parse::<Uuid>().map_err(|_| Refusal::NotFound)?;
    let mut tx = app.db.begin().await?;
    let patient = store::fetch(&mut tx, id).await?.ok_or(Refusal::NotFound)?;
    audit::record(&mut tx, entry(&actor, Action::Viewed, id, &[])).await?;
    tx.commit().await?;
    Ok(Json(patient))
}

#[derive(serde::Deserialize)]
struct Paging {
    limit: Option<i64>,
    after: Option<String>,
}

#[derive(serde::Serialize)]
struct Found {
    items: Vec<Summary>,
    next: Option<String>,
}

async fn search(
    State(app): State<App>,
    actor: Actor,
    Query(paging): Query<Paging>,
    body: Bytes,
) -> Result<Json<Found>, Refusal> {
    access::allow(&actor, "search_patients", None)?;
    let after = match paging.after {
        Some(cursor) => Some(
            cursor
                .parse::<Uuid>()
                .map_err(|_| Refusal::Failed(ApiError::BadRequest))?,
        ),
        None => None,
    };
    let limit = paging.limit.unwrap_or(20).clamp(1, 100);
    let Ok(mut wanted) = serde_json::from_slice::<Search>(&body) else {
        return Err(Refusal::Invalid(vec![]));
    };
    checked(wanted.check())?;
    let mut tx = app.db.begin().await?;
    let mut items = store::find(&mut tx, &wanted, after, limit + 1).await?;
    let more = items.len() as i64 > limit;
    items.truncate(limit as usize);
    let next = more
        .then(|| items.last().map(|last| last.id.to_string()))
        .flatten();
    for patient in &items {
        audit::record(&mut tx, entry(&actor, Action::Viewed, patient.id, &[])).await?;
    }
    tx.commit().await?;
    Ok(Json(Found { items, next }))
}

fn parse_change(body: &[u8]) -> Result<Change, Refusal> {
    let Ok(value) = serde_json::from_slice::<serde_json::Value>(body) else {
        return Err(Refusal::Invalid(vec![]));
    };
    if let Ok(change) = serde_json::from_value(value.clone()) {
        return Ok(change);
    }
    let Some(sent) = value.as_object() else {
        return Err(Refusal::Invalid(vec![]));
    };
    let mut problems = Problems::new();
    if !sent.contains_key("version") {
        problems.push(("version", "required"));
    }
    for field in FIELDS.iter().take(10).copied().chain(["version"]) {
        let Some(given) = sent.get(field) else {
            continue;
        };
        let mut probe = json!({ "version": 1 });
        probe[field] = given.clone();
        if serde_json::from_value::<Change>(probe).is_err() {
            problems.push((field, "invalid"));
        }
    }
    Err(Refusal::Invalid(problems))
}

pub fn patient_id(id: &str) -> Result<Uuid, Refusal> {
    id.parse::<Uuid>().map_err(|_| Refusal::NotFound)
}

pub fn outdated() -> Refusal {
    Refusal::Failed(ApiError::Conflict)
}

async fn change(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Json<Patient>, Refusal> {
    access::allow(&actor, "change_patient", None)?;
    let id = patient_id(&id)?;
    let change = parse_change(&body)?;
    let version = change.version;
    let mut tx = app.db.begin().await?;
    let now = store::lock(&mut tx, id).await?.ok_or(Refusal::NotFound)?;
    if version != now.version {
        return Err(outdated());
    }
    if now.archived {
        return Err(Refusal::Conflict(
            "patient_archived",
            "This patient is archived and can't be changed.",
        ));
    }
    let mut merged = change.merged(&now);
    checked(merged.check())?;
    let fields = merged.differences(&now);
    if fields.is_empty() {
        return Ok(Json(now));
    }
    let saved = match store::update(&mut tx, id, &merged).await {
        Err(sqlx::Error::Database(error)) if error.is_unique_violation() => {
            return Err(Refusal::Invalid(vec![("medical_record_number", "taken")]));
        }
        other => other?,
    };
    audit::record(&mut tx, entry(&actor, Action::Changed, id, &fields)).await?;
    store::announce(&mut tx, "patient.changed", &saved).await?;
    tx.commit().await?;
    Ok(Json(saved))
}

async fn archive(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<Json<Patient>, Refusal> {
    access::allow(&actor, "archive_patient", None)?;
    let id = patient_id(&id)?;
    let Ok(Archive { version }) = serde_json::from_slice(&body) else {
        return Err(Refusal::Invalid(vec![("version", "required")]));
    };
    let mut tx = app.db.begin().await?;
    let now = store::lock(&mut tx, id).await?.ok_or(Refusal::NotFound)?;
    if version != now.version {
        return Err(outdated());
    }
    if now.archived {
        return Err(Refusal::Conflict(
            "patient_archived",
            "This patient is already archived.",
        ));
    }
    let saved = store::archive(&mut tx, id).await?;
    audit::record(&mut tx, entry(&actor, Action::Archived, id, &[])).await?;
    store::announce(&mut tx, "patient.archived", &saved).await?;
    tx.commit().await?;
    Ok(Json(saved))
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Wanted {
    patient_ids: Vec<Uuid>,
}

#[derive(serde::Serialize)]
struct Matches {
    patients: Vec<Matching>,
}

fn service_person(name: &str) -> Uuid {
    let mut bytes = [0u8; 16];
    for (slot, byte) in bytes.iter_mut().zip(name.bytes()) {
        *slot = byte;
    }
    Uuid::from_bytes(bytes)
}

async fn matching_fields(
    State(app): State<App>,
    service: Service,
    body: Bytes,
) -> Result<Json<Matches>, Refusal> {
    access::allow_service(&service, "get_patient_matching_fields")?;
    let Ok(Wanted { mut patient_ids }) = serde_json::from_slice(&body) else {
        return Err(Refusal::Invalid(vec![("patient_ids", "invalid")]));
    };
    if patient_ids.is_empty() || patient_ids.len() > 100 {
        return Err(Refusal::Invalid(vec![("patient_ids", "invalid")]));
    }
    patient_ids.sort();
    patient_ids.dedup();
    let reader = Actor {
        person: service_person(&service.name),
        role: Role::Viewer,
        hospital: None,
        emergency_reason: None,
    };
    let mut tx = app.db.begin().await?;
    let patients = store::matching(&mut tx, &patient_ids).await?;
    for found in &patients {
        let mut viewed = entry(&reader, Action::Viewed, found.id, &[]);
        viewed.part = "matching_fields";
        audit::record(&mut tx, viewed).await?;
    }
    tx.commit().await?;
    Ok(Json(Matches { patients }))
}

#[derive(serde::Serialize)]
struct Moment {
    id: Uuid,
    action: &'static str,
    fields: Vec<String>,
    person_id: Uuid,
    happened_at: chrono::DateTime<chrono::Utc>,
}

#[derive(serde::Serialize)]
struct Changes {
    items: Vec<Moment>,
    next: Option<String>,
}

fn history_word(action: &str, part: &str) -> Option<&'static str> {
    match (part, action) {
        ("patients", "created") => Some("registered"),
        ("patients", "viewed") => Some("viewed"),
        ("patients", "changed") => Some("changed"),
        ("patients", "archived") => Some("archived"),
        ("contact_added", _) => Some("contact_added"),
        ("contact_changed", _) => Some("contact_changed"),
        ("contact_removed", _) => Some("contact_removed"),
        _ => None,
    }
}

async fn history(
    State(app): State<App>,
    actor: Actor,
    Path(id): Path<String>,
    Query(paging): Query<Paging>,
) -> Result<Json<Changes>, Refusal> {
    access::allow(&actor, "list_patient_history", None)?;
    let id = patient_id(&id)?;
    let hospital = actor.hospital.ok_or(Refusal::Denied)?;
    let after = match paging.after {
        Some(cursor) => Some(
            cursor
                .parse::<i64>()
                .map_err(|_| Refusal::Failed(ApiError::BadRequest))?,
        ),
        None => None,
    };
    let limit = paging.limit.unwrap_or(20).clamp(1, 100);
    let mut tx = app.db.begin().await?;
    store::fetch(&mut tx, id).await?.ok_or(Refusal::NotFound)?;
    let mut shown: Vec<(i64, Moment)> = Vec::new();
    let mut cursor = after;
    'pages: loop {
        let batch = audit::recent(&mut *tx, id, hospital, cursor, 200).await?;
        let last = batch.len() < 200;
        for logged in batch {
            cursor = Some(logged.position);
            let Some(action) = history_word(&logged.action, &logged.part) else {
                continue;
            };
            shown.push((
                logged.position,
                Moment {
                    action,
                    id: logged.id,
                    fields: logged.fields,
                    person_id: logged.person,
                    happened_at: logged.at,
                },
            ));
            if shown.len() as i64 > limit {
                break 'pages;
            }
        }
        if last {
            break;
        }
    }
    let more = shown.len() as i64 > limit;
    shown.truncate(limit as usize);
    let next = more
        .then(|| shown.last().map(|(position, _)| position.to_string()))
        .flatten();
    audit::record(&mut tx, entry(&actor, Action::Viewed, id, &[])).await?;
    tx.commit().await?;
    let items = shown.into_iter().map(|(_, moment)| moment).collect();
    Ok(Json(Changes { items, next }))
}
