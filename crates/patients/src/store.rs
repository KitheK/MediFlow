use chrono::Utc;
use platform::Event;
use sqlx::{PgConnection, PgTransaction};
use uuid::Uuid;

use crate::model::{NewPatient, Patient};

pub async fn lock_name(tx: &mut PgConnection, patient: &NewPatient) -> sqlx::Result<()> {
    sqlx::query(
        "select pg_advisory_xact_lock(hashtextextended(\
         lower($1) || '|' || lower($2) || '|' || $3::text, 0))",
    )
    .bind(&patient.last_name)
    .bind(&patient.first_name)
    .bind(patient.birth_date)
    .execute(tx)
    .await
    .map(|_| ())
}

pub async fn has_twin(tx: &mut PgConnection, patient: &NewPatient) -> sqlx::Result<bool> {
    sqlx::query_scalar(
        "select exists (select 1 from patients.patients where not archived and birth_date = $1 \
         and lower(last_name) = lower($2) and lower(first_name) = lower($3))",
    )
    .bind(patient.birth_date)
    .bind(&patient.last_name)
    .bind(&patient.first_name)
    .fetch_one(tx)
    .await
}

pub async fn insert(tx: &mut PgConnection, patient: &NewPatient) -> sqlx::Result<Patient> {
    sqlx::query_as(
        "insert into patients.patients (id, first_name, last_name, birth_date, sex, phone, email, \
         address, insurance_provider, insurance_number, medical_record_number) \
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning *",
    )
    .bind(Uuid::now_v7())
    .bind(&patient.first_name)
    .bind(&patient.last_name)
    .bind(patient.birth_date)
    .bind(patient.sex.word())
    .bind(&patient.phone)
    .bind(&patient.email)
    .bind(&patient.address)
    .bind(&patient.insurance_provider)
    .bind(&patient.insurance_number)
    .bind(&patient.medical_record_number)
    .fetch_one(tx)
    .await
}

pub async fn fetch(tx: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Patient>> {
    sqlx::query_as("select * from patients.patients where id = $1")
        .bind(id)
        .fetch_optional(tx)
        .await
}

pub async fn announce(
    tx: &mut PgTransaction<'_>,
    kind: &str,
    patient: &Patient,
) -> sqlx::Result<()> {
    platform::publish(
        tx,
        Event {
            id: Uuid::now_v7(),
            kind: kind.into(),
            subject: patient.id,
            at: Utc::now(),
            data: serde_json::json!({ "patient_id": patient.id, "version": patient.version }),
        },
    )
    .await
}
