use access::{Actor, Denied};
use audit::{Action, Entry};
use axum::{
    Json, Router,
    body::Bytes,
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::get,
};
use platform::{ApiError, App};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{PgConnection, PgTransaction, types::Json as Jsonb};
use uuid::Uuid;

use crate::model::{Change, KINDS, NKA, NewEntry, Problems, Row};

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

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        match self {
            Refusal::Denied => Denied.into_response(),
            Refusal::NotFound => ApiError::NotFound.into_response(),
            Refusal::Failed(error) => error.into_response(),
            Refusal::Conflict(code, message) => (
                StatusCode::CONFLICT,
                Json(json!({ "code": code, "message": message })),
            )
                .into_response(),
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
        .route(
            "/patients/{patient_id}/clinical/{kind}",
            get(list).post(add),
        )
        .route(
            "/patients/{patient_id}/clinical/{kind}/{entry_id}",
            get(open).patch(change),
        )
}

fn id(text: &str) -> Result<Uuid, Refusal> {
    text.parse::<Uuid>().map_err(|_| Refusal::NotFound)
}

fn kind(word: &str) -> Result<&'static str, Refusal> {
    KINDS
        .into_iter()
        .find(|known| *known == word)
        .ok_or(Refusal::NotFound)
}

fn parse<T: for<'a> Deserialize<'a>>(body: &[u8]) -> Result<T, Refusal> {
    serde_json::from_slice(body).map_err(|_| Refusal::Invalid(vec![]))
}

fn checked(problems: Problems) -> Result<(), Refusal> {
    if problems.is_empty() {
        Ok(())
    } else {
        Err(Refusal::Invalid(problems))
    }
}

async fn lock_patient(tx: &mut PgConnection, patient: Uuid) -> Result<bool, Refusal> {
    sqlx::query_scalar("select archived from patients.patients where id = $1 for update")
        .bind(patient)
        .fetch_optional(tx)
        .await?
        .ok_or(Refusal::NotFound)
}

fn archived_refusal(archived: bool) -> Result<(), Refusal> {
    if archived {
        return Err(Refusal::Conflict(
            "patient_archived",
            "This patient is archived and can't be changed.",
        ));
    }
    Ok(())
}

async fn open_patient(tx: &mut PgConnection, patient: Uuid) -> Result<(), Refusal> {
    archived_refusal(lock_patient(tx, patient).await?)
}

async fn note(
    tx: &mut PgTransaction<'_>,
    actor: &Actor,
    action: Action,
    kind: &'static str,
    record: Uuid,
    patient: Uuid,
    fields: &[&'static str],
) -> Result<(), Refusal> {
    let entry = Entry {
        actor,
        action,
        part: kind,
        record,
        patient: Some(patient),
        fields,
        reason: None,
    };
    audit::record(tx, entry).await?;
    Ok(())
}

async fn guard_allergies(
    tx: &mut PgConnection,
    patient: Uuid,
    entry: Uuid,
    no_known_allergies: bool,
) -> Result<(), Refusal> {
    let clash: bool = sqlx::query_scalar(
        "select exists (select 1 from medicines.entries where patient_id = $1 and kind = 'allergy' \
         and status = 'active' and id <> $2 and ($3 or code ->> 'value' = $4))",
    )
    .bind(patient)
    .bind(entry)
    .bind(no_known_allergies)
    .bind(NKA)
    .fetch_one(tx)
    .await?;
    if clash {
        return Err(Refusal::Conflict(
            "allergy_list_contradicts",
            "No known allergies cannot be active beside another active allergy.",
        ));
    }
    Ok(())
}

#[derive(Deserialize)]
struct Paging {
    limit: Option<i64>,
    after: Option<String>,
}

async fn list(
    State(app): State<App>,
    actor: Actor,
    Path((patient, word)): Path<(String, String)>,
    Query(paging): Query<Paging>,
) -> Result<Json<Value>, Refusal> {
    access::allow(&actor, "list_clinical_entries", None)?;
    let (patient, kind) = (id(&patient)?, kind(&word)?);
    let after = match paging.after {
        Some(cursor) => Some(
            cursor
                .parse::<Uuid>()
                .map_err(|_| Refusal::Failed(ApiError::BadRequest))?,
        ),
        None => None,
    };
    let limit = paging.limit.unwrap_or(20).clamp(1, 100);
    let mut tx = app.db.begin().await?;
    sqlx::query_scalar::<_, Uuid>("select id from patients.patients where id = $1")
        .bind(patient)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(Refusal::NotFound)?;
    let mut rows: Vec<Row> = sqlx::query_as(
        "select * from medicines.entries where patient_id = $1 and kind = $2 \
         and ($3::uuid is null or id < $3) order by id desc limit $4",
    )
    .bind(patient)
    .bind(kind)
    .bind(after)
    .bind(limit + 1)
    .fetch_all(&mut *tx)
    .await?;
    let more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    let next = more
        .then(|| rows.last().map(|last| last.id.to_string()))
        .flatten();
    note(&mut tx, &actor, Action::Viewed, kind, patient, patient, &[]).await?;
    tx.commit().await?;
    Ok(Json(json!({ "items": rows, "next": next })))
}

async fn add(
    State(app): State<App>,
    actor: Actor,
    Path((patient, word)): Path<(String, String)>,
    body: Bytes,
) -> Result<(StatusCode, Json<Row>), Refusal> {
    access::allow(&actor, "add_clinical_entry", None)?;
    let (patient, kind) = (id(&patient)?, kind(&word)?);
    let mut new: NewEntry = parse(&body)?;
    checked(new.check(kind, &["active", "resolved"]))?;
    let no_known_allergies = new.is_no_known_allergies(kind);
    let mut tx = app.db.begin().await?;
    open_patient(&mut tx, patient).await?;
    let entry = Uuid::now_v7();
    if kind == "allergy" && new.status.as_deref() == Some("active") {
        guard_allergies(&mut tx, patient, entry, no_known_allergies).await?;
    }
    let saved: Row = sqlx::query_as(
        "insert into medicines.entries (id, patient_id, kind, code, name, on_date, author_id, source, status, \
         severity, dose, notes) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning *",
    )
    .bind(entry)
    .bind(patient)
    .bind(kind)
    .bind(Jsonb(&new.code))
    .bind(&new.name)
    .bind(new.on_date)
    .bind(actor.person)
    .bind(Jsonb(&new.source))
    .bind(&new.status)
    .bind(&new.severity)
    .bind(&new.dose)
    .bind(&new.notes)
    .fetch_one(&mut *tx)
    .await?;
    keep_version(&mut tx, entry, actor.person).await?;
    note(&mut tx, &actor, Action::Created, kind, entry, patient, &[]).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(saved)))
}

async fn keep_version(tx: &mut PgConnection, entry: Uuid, by: Uuid) -> Result<(), Refusal> {
    sqlx::query(
        "insert into medicines.entry_versions (entry_id, version, snapshot, changed_by) \
         select id, version, to_jsonb(e), $2 from medicines.entries e where id = $1",
    )
    .bind(entry)
    .bind(by)
    .execute(tx)
    .await?;
    Ok(())
}

async fn open(
    State(app): State<App>,
    actor: Actor,
    Path((patient, word, entry)): Path<(String, String, String)>,
) -> Result<Json<Row>, Refusal> {
    access::allow(&actor, "get_clinical_entry", None)?;
    let (patient, kind, entry) = (id(&patient)?, kind(&word)?, id(&entry)?);
    let mut tx = app.db.begin().await?;
    let row: Row = sqlx::query_as(
        "select * from medicines.entries where id = $1 and patient_id = $2 and kind = $3",
    )
    .bind(entry)
    .bind(patient)
    .bind(kind)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(Refusal::NotFound)?;
    note(&mut tx, &actor, Action::Viewed, kind, entry, patient, &[]).await?;
    tx.commit().await?;
    Ok(Json(row))
}

async fn change(
    State(app): State<App>,
    actor: Actor,
    Path((patient, word, entry)): Path<(String, String, String)>,
    body: Bytes,
) -> Result<Json<Row>, Refusal> {
    access::allow(&actor, "change_clinical_entry", None)?;
    let (patient, kind, entry) = (id(&patient)?, kind(&word)?, id(&entry)?);
    let change: Change = parse(&body)?;
    let sent = change.version;
    let mut tx = app.db.begin().await?;
    let archived = lock_patient(&mut tx, patient).await?;
    let stored: Row = sqlx::query_as(
        "select * from medicines.entries where id = $1 and patient_id = $2 and kind = $3 for update",
    )
    .bind(entry)
    .bind(patient)
    .bind(kind)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or(Refusal::NotFound)?;
    if stored.version != sent {
        return Err(Refusal::Failed(ApiError::Conflict));
    }
    archived_refusal(archived)?;
    if stored.status == "entered_in_error" {
        return Err(Refusal::Conflict(
            "entry_withdrawn",
            "This entry was withdrawn and can't be changed.",
        ));
    }
    let mut merged = change.merge(&stored);
    checked(merged.check(kind, &["active", "resolved", "entered_in_error"]))?;
    let fields = stored.differs(&merged);
    if fields.is_empty() {
        note(&mut tx, &actor, Action::Viewed, kind, entry, patient, &[]).await?;
        tx.commit().await?;
        return Ok(Json(stored));
    }
    if kind == "allergy" && merged.status.as_deref() == Some("active") && stored.status != "active"
    {
        let none = merged.is_no_known_allergies(kind);
        guard_allergies(&mut tx, patient, entry, none).await?;
    }
    let saved: Row = sqlx::query_as(
        "update medicines.entries set name = $2, on_date = $3, status = $4, severity = $5, dose = $6, \
         notes = $7, version = version + 1, changed_at = now() where id = $1 returning *",
    )
    .bind(entry)
    .bind(&merged.name)
    .bind(merged.on_date)
    .bind(&merged.status)
    .bind(&merged.severity)
    .bind(&merged.dose)
    .bind(&merged.notes)
    .fetch_one(&mut *tx)
    .await?;
    keep_version(&mut tx, entry, actor.person).await?;
    note(
        &mut tx,
        &actor,
        Action::Changed,
        kind,
        entry,
        patient,
        &fields,
    )
    .await?;
    tx.commit().await?;
    Ok(Json(saved))
}
