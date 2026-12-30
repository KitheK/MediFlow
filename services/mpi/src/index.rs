use audit::Action;
use chrono::NaiveDate;
use matching::{Prepared, Record, Verdict};
use serde::Deserialize;
use sqlx::{PgPool, PgTransaction};
use uuid::Uuid;

use crate::{
    matches,
    regions::{Fields, Regions},
};

const LOCK: i64 = 0x6d70_6931;

#[derive(Debug, Deserialize)]
pub struct Incoming {
    pub id: Uuid,
    pub kind: String,
    pub subject: Uuid,
    pub region: String,
}

#[derive(sqlx::FromRow)]
pub struct Candidate {
    pub patient_id: Uuid,
    pub region: String,
    given_name: String,
    family_name: String,
    birth_date: NaiveDate,
    address: String,
}

impl Candidate {
    pub fn prepared(&self) -> Prepared {
        Prepared::new(&Record {
            id: self.patient_id,
            given_name: self.given_name.clone(),
            family_name: self.family_name.clone(),
            birth_date: self.birth_date,
            address: self.address.clone(),
        })
    }
}

pub async fn group(tx: &mut PgTransaction<'_>, patient: Uuid) -> sqlx::Result<Vec<Candidate>> {
    sqlx::query_as(
        "select patient_id, region, given_name, family_name, birth_date, address from mpi.records \
         where national_id = (select national_id from mpi.records where patient_id = $1)",
    )
    .bind(patient)
    .fetch_all(&mut **tx)
    .await
}

pub async fn take_in(db: &PgPool, regions: &Regions, incoming: &Incoming) -> anyhow::Result<()> {
    let patient = incoming.subject;
    let fields = match incoming.kind.as_str() {
        "patient.created" | "patient.changed" => regions.fetch(&incoming.region, patient).await?,
        _ => None,
    };
    let mut tx = db.begin().await?;
    sqlx::query("select pg_advisory_xact_lock($1)")
        .bind(LOCK)
        .execute(&mut *tx)
        .await?;
    let fresh =
        sqlx::query("insert into mpi.seen_events (event_id) values ($1) on conflict do nothing")
            .bind(incoming.id)
            .execute(&mut *tx)
            .await?
            .rows_affected();
    if fresh == 1 {
        if let Some(fields) = fields {
            place(&mut tx, &incoming.region, patient, fields).await?;
        }
        tx.commit().await?;
    }
    Ok(())
}

async fn place(
    tx: &mut PgTransaction<'_>,
    region: &str,
    patient: Uuid,
    fields: Fields,
) -> sqlx::Result<()> {
    let address = fields.address.unwrap_or_default();
    let national = Uuid::now_v7();
    let created: Option<bool> = sqlx::query_scalar(
        "insert into mpi.records (patient_id, region, national_id, version, given_name, \
         family_name, birth_date, address) values ($1, $2, $3, $4, $5, $6, $7, $8) \
         on conflict (patient_id) do update set version = $4, given_name = $5, family_name = $6, \
         birth_date = $7, address = $8 where mpi.records.version <= $4 returning xmax = 0",
    )
    .bind(patient)
    .bind(region)
    .bind(national)
    .bind(fields.version)
    .bind(&fields.first_name)
    .bind(&fields.last_name)
    .bind(fields.birth_date)
    .bind(&address)
    .fetch_optional(&mut **tx)
    .await?;
    let Some(created) = created else {
        return Ok(());
    };
    let action = [Action::Changed, Action::Created][usize::from(created)];
    let named = &["national_id", "name", "birth_date", "address"];
    matches::log(tx, action, "national_record", patient, patient, named).await?;
    let me: Candidate = sqlx::query_as(
        "select patient_id, region, given_name, family_name, birth_date, address from mpi.records \
         where patient_id = $1",
    )
    .bind(patient)
    .fetch_one(&mut **tx)
    .await?;
    let others: Vec<Candidate> = sqlx::query_as(
        "select patient_id, region, given_name, family_name, birth_date, address from mpi.records \
         where patient_id <> $1 and national_id <> (select national_id from mpi.records \
         where patient_id = $1) and (extract(year from birth_date) = extract(year from $2::date) \
         or lower(family_name) = lower($3))",
    )
    .bind(patient)
    .bind(me.birth_date)
    .bind(&me.family_name)
    .fetch_all(&mut **tx)
    .await?;
    let mine = me.prepared();
    for other in others {
        let score = matching::score(&mine, &other.prepared());
        if score.verdict == Verdict::NoMatch {
            continue;
        }
        matches::open(tx, me.patient_id, other.patient_id, score.value).await?;
    }
    Ok(())
}
