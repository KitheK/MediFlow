use chrono::Utc;
use platform::Event;
use sqlx::{PgConnection, PgTransaction, QueryBuilder};
use uuid::Uuid;

use crate::model::{Matching, NewPatient, Patient, Search, Summary};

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

pub async fn lock(tx: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<Patient>> {
    sqlx::query_as("select * from patients.patients where id = $1 for update")
        .bind(id)
        .fetch_optional(tx)
        .await
}

pub async fn update(
    tx: &mut PgConnection,
    id: Uuid,
    patient: &NewPatient,
) -> sqlx::Result<Patient> {
    sqlx::query_as(
        "update patients.patients set first_name = $2, last_name = $3, birth_date = $4, sex = $5, \
         phone = $6, email = $7, address = $8, insurance_provider = $9, insurance_number = $10, \
         medical_record_number = $11, version = version + 1, changed_at = now() \
         where id = $1 returning *",
    )
    .bind(id)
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

pub async fn archive(tx: &mut PgConnection, id: Uuid) -> sqlx::Result<Patient> {
    sqlx::query_as(
        "update patients.patients set archived = true, version = version + 1, changed_at = now() \
         where id = $1 returning *",
    )
    .bind(id)
    .fetch_one(tx)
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

fn like_prefix(text: &str) -> String {
    let mut pattern = String::with_capacity(text.len() + 1);
    for letter in text.to_lowercase().chars() {
        if matches!(letter, '\\' | '%' | '_') {
            pattern.push('\\');
        }
        pattern.push(letter);
    }
    pattern.push('%');
    pattern
}

pub async fn find(
    tx: &mut PgConnection,
    search: &Search,
    after: Option<Uuid>,
    limit: i64,
) -> sqlx::Result<Vec<Summary>> {
    let mut query = QueryBuilder::new(
        "select id, version, first_name, last_name, birth_date, medical_record_number, archived \
         from patients.patients where true",
    );
    if let Some(name) = &search.last_name {
        query
            .push(" and lower(last_name) like ")
            .push_bind(like_prefix(name));
    }
    if let Some(name) = &search.first_name {
        query
            .push(" and lower(first_name) like ")
            .push_bind(like_prefix(name));
    }
    if let Some(day) = search.birth_date {
        query.push(" and birth_date = ").push_bind(day);
    }
    if let Some(number) = &search.medical_record_number {
        query
            .push(" and medical_record_number = ")
            .push_bind(number);
    }
    if !search.include_archived {
        query.push(" and not archived");
    }
    if let Some(id) = after {
        query.push(" and id > ").push_bind(id);
    }
    query.push(" order by id limit ").push_bind(limit);
    query.build_query_as().fetch_all(tx).await
}

pub async fn matching(tx: &mut PgConnection, ids: &[Uuid]) -> sqlx::Result<Vec<Matching>> {
    sqlx::query_as(
        "select id, version, first_name, last_name, birth_date, sex, address, phone, email \
         from patients.patients where id = any($1) order by id",
    )
    .bind(ids)
    .fetch_all(tx)
    .await
}
