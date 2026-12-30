use audit::{Action, Entry};
use axum::{
    Json,
    body::Bytes,
    extract::{Path, Query, State},
    http::StatusCode,
};
use platform::{ApiError, App};
use serde::{Deserialize, Serialize};
use sqlx::{PgConnection, PgTransaction};
use uuid::Uuid;

use crate::model::{Problems, optional, present, required};
use crate::routes::{Refusal, checked, outdated, patient_id};
use crate::store;

#[derive(Serialize, sqlx::FromRow)]
pub struct Contact {
    pub id: Uuid,
    pub version: i32,
    pub name: String,
    pub relationship: String,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub emergency: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewContact {
    pub name: String,
    pub relationship: String,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub emergency: bool,
}

impl NewContact {
    fn check(&mut self) -> Problems {
        let mut problems = Vec::new();
        required("name", &mut self.name, 100, &mut problems);
        required("relationship", &mut self.relationship, 50, &mut problems);
        optional("phone", &mut self.phone, Some(20), &mut problems);
        optional("email", &mut self.email, None, &mut problems);
        problems
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ContactChange {
    pub version: i32,
    pub name: Option<String>,
    pub relationship: Option<String>,
    #[serde(default, deserialize_with = "present")]
    pub phone: Option<Option<String>>,
    #[serde(default, deserialize_with = "present")]
    pub email: Option<Option<String>>,
    pub emergency: Option<bool>,
}

impl ContactChange {
    fn merged(self, now: &Contact) -> NewContact {
        NewContact {
            name: self.name.unwrap_or_else(|| now.name.clone()),
            relationship: self
                .relationship
                .unwrap_or_else(|| now.relationship.clone()),
            phone: self.phone.unwrap_or_else(|| now.phone.clone()),
            email: self.email.unwrap_or_else(|| now.email.clone()),
            emergency: self.emergency.unwrap_or(now.emergency),
        }
    }
}

impl NewContact {
    fn differences(&self, now: &Contact) -> Vec<&'static str> {
        [
            ("name", self.name == now.name),
            ("relationship", self.relationship == now.relationship),
            ("phone", self.phone == now.phone),
            ("email", self.email == now.email),
            ("emergency", self.emergency == now.emergency),
        ]
        .into_iter()
        .filter(|(_, same)| !same)
        .map(|(field, _)| field)
        .collect()
    }
}

#[derive(Deserialize)]
pub struct Paging {
    limit: Option<i64>,
    after: Option<String>,
}

#[derive(Deserialize)]
pub struct Removal {
    version: Option<String>,
}

#[derive(Serialize)]
pub struct Contacts {
    items: Vec<Contact>,
    next: Option<String>,
}

async fn open_patient(tx: &mut PgConnection, id: Uuid) -> Result<bool, Refusal> {
    Ok(store::lock(tx, id)
        .await?
        .ok_or(Refusal::NotFound)?
        .archived)
}

fn archived() -> Refusal {
    Refusal::Conflict(
        "patient_archived",
        "This patient is archived and can't be changed.",
    )
}

fn parse<T: for<'a> Deserialize<'a>>(body: &[u8]) -> Result<T, Refusal> {
    serde_json::from_slice(body).map_err(|_| Refusal::Invalid(vec![]))
}

async fn note(
    tx: &mut PgTransaction<'_>,
    actor: &access::Actor,
    action: Action,
    part: &'static str,
    patient: Uuid,
    fields: &[&'static str],
) -> Result<(), Refusal> {
    let entry = Entry {
        actor,
        action,
        part,
        record: patient,
        patient: Some(patient),
        fields,
        reason: None,
    };
    audit::record(tx, entry).await?;
    Ok(())
}

pub async fn list(
    State(app): State<App>,
    actor: access::Actor,
    Path(id): Path<String>,
    Query(paging): Query<Paging>,
) -> Result<Json<Contacts>, Refusal> {
    access::allow(&actor, "list_patient_contacts", None)?;
    let id = patient_id(&id)?;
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
    store::fetch(&mut tx, id).await?.ok_or(Refusal::NotFound)?;
    let mut items: Vec<Contact> = sqlx::query_as(
        "select id, version, name, relationship, phone, email, emergency from patients.contacts where patient_id = $1 \
         and ($2::uuid is null or id > $2) order by id limit $3"
    )
    .bind(id)
    .bind(after)
    .bind(limit + 1)
    .fetch_all(&mut *tx)
    .await?;
    let more = items.len() as i64 > limit;
    items.truncate(limit as usize);
    let next = more
        .then(|| items.last().map(|last| last.id.to_string()))
        .flatten();
    note(&mut tx, &actor, Action::Viewed, "contacts", id, &[]).await?;
    tx.commit().await?;
    Ok(Json(Contacts { items, next }))
}

pub async fn add(
    State(app): State<App>,
    actor: access::Actor,
    Path(id): Path<String>,
    body: Bytes,
) -> Result<(StatusCode, Json<Contact>), Refusal> {
    access::allow(&actor, "add_patient_contact", None)?;
    let id = patient_id(&id)?;
    let mut new: NewContact = parse(&body)?;
    checked(new.check())?;
    let mut tx = app.db.begin().await?;
    if open_patient(&mut tx, id).await? {
        return Err(archived());
    }
    let saved: Contact = sqlx::query_as(
        "insert into patients.contacts (id, patient_id, name, relationship, phone, email, \
         emergency) values ($1, $2, $3, $4, $5, $6, $7) returning id, version, name, relationship, phone, email, emergency"
    )
    .bind(Uuid::now_v7())
    .bind(id)
    .bind(&new.name)
    .bind(&new.relationship)
    .bind(&new.phone)
    .bind(&new.email)
    .bind(new.emergency)
    .fetch_one(&mut *tx)
    .await?;
    note(&mut tx, &actor, Action::Created, "contact_added", id, &[]).await?;
    tx.commit().await?;
    Ok((StatusCode::CREATED, Json(saved)))
}

async fn lock_contact(
    tx: &mut PgConnection,
    patient: Uuid,
    contact: Uuid,
) -> Result<Contact, Refusal> {
    sqlx::query_as(
        "select id, version, name, relationship, phone, email, emergency from patients.contacts where id = $1 and patient_id = $2 for update"
    )
    .bind(contact)
    .bind(patient)
    .fetch_optional(tx)
    .await?
    .ok_or(Refusal::NotFound)
}

pub async fn change(
    State(app): State<App>,
    actor: access::Actor,
    Path((id, contact)): Path<(String, String)>,
    body: Bytes,
) -> Result<Json<Contact>, Refusal> {
    access::allow(&actor, "change_patient_contact", None)?;
    let (id, contact) = (patient_id(&id)?, patient_id(&contact)?);
    let change: ContactChange = parse(&body)?;
    let version = change.version;
    let mut tx = app.db.begin().await?;
    let patient_archived = open_patient(&mut tx, id).await?;
    let now = lock_contact(&mut tx, id, contact).await?;
    if version != now.version {
        return Err(outdated());
    }
    if patient_archived {
        return Err(archived());
    }
    let mut merged = change.merged(&now);
    checked(merged.check())?;
    let fields = merged.differences(&now);
    if fields.is_empty() {
        return Ok(Json(now));
    }
    let saved: Contact = sqlx::query_as(
        "update patients.contacts set name = $2, relationship = $3, phone = $4, email = $5, \
         emergency = $6, version = version + 1, changed_at = now() where id = $1 \
         returning id, version, name, relationship, phone, email, emergency",
    )
    .bind(contact)
    .bind(&merged.name)
    .bind(&merged.relationship)
    .bind(&merged.phone)
    .bind(&merged.email)
    .bind(merged.emergency)
    .fetch_one(&mut *tx)
    .await?;
    note(
        &mut tx,
        &actor,
        Action::Changed,
        "contact_changed",
        id,
        &fields,
    )
    .await?;
    tx.commit().await?;
    Ok(Json(saved))
}

pub async fn remove(
    State(app): State<App>,
    actor: access::Actor,
    Path((id, contact)): Path<(String, String)>,
    Query(removal): Query<Removal>,
) -> Result<StatusCode, Refusal> {
    access::allow(&actor, "remove_patient_contact", None)?;
    let (id, contact) = (patient_id(&id)?, patient_id(&contact)?);
    let version = removal
        .version
        .and_then(|text| text.parse::<i32>().ok())
        .ok_or(Refusal::Invalid(vec![("version", "required")]))?;
    let mut tx = app.db.begin().await?;
    let patient_archived = open_patient(&mut tx, id).await?;
    let now = lock_contact(&mut tx, id, contact).await?;
    if version != now.version {
        return Err(outdated());
    }
    if patient_archived {
        return Err(archived());
    }
    sqlx::query("delete from patients.contacts where id = $1")
        .bind(contact)
        .execute(&mut *tx)
        .await?;
    note(&mut tx, &actor, Action::Changed, "contact_removed", id, &[]).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}
