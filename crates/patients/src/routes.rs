use access::{Actor, Denied};
use audit::{Action, Entry};
use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
};
use platform::{ApiError, App};
use serde_json::json;
use uuid::Uuid;

use crate::model::{NewPatient, Patient, Problems};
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
        .route("/patients/{patient_id}", get(open))
}

fn checked(problems: Problems) -> Result<(), Refusal> {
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

async fn register(
    State(app): State<App>,
    actor: Actor,
    Json(mut new): Json<NewPatient>,
) -> Result<(StatusCode, Json<Patient>), Refusal> {
    access::allow(&actor, "register_patient", None)?;
    checked(new.check())?;
    let mut tx = app.db.begin().await?;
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
    Path(id): Path<Uuid>,
) -> Result<Json<Patient>, Refusal> {
    access::allow(&actor, "get_patient", None)?;
    let mut tx = app.db.begin().await?;
    let patient = store::fetch(&mut tx, id).await?.ok_or(Refusal::NotFound)?;
    audit::record(&mut tx, entry(&actor, Action::Viewed, id, &[])).await?;
    tx.commit().await?;
    Ok(Json(patient))
}
