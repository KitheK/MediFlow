use access::{Actor, Role};
use audit::{Action, Entry};
use chrono::Utc;
use matching::Verdict;
use platform::Event;
use sqlx::PgTransaction;
use uuid::Uuid;

use crate::index::group;

pub const MPI: Uuid = Uuid::from_u128(0x019b_6c3e_7a00_7000_8000_6d70_6900_0000);

pub async fn open(
    tx: &mut PgTransaction<'_>,
    a: Uuid,
    b: Uuid,
    score: f64,
    may_join: bool,
) -> sqlx::Result<()> {
    let (first, second) = (a.min(b), a.max(b));
    let id = Uuid::now_v7();
    let inserted = sqlx::query(
        "insert into mpi.matches (id, status, first_patient_id, second_patient_id, score) \
         values ($1, 'proposed', $2, $3, $4) on conflict do nothing",
    )
    .bind(id)
    .bind(first)
    .bind(second)
    .bind(score.clamp(0.0, 1.0))
    .execute(&mut **tx)
    .await?
    .rows_affected();
    if inserted == 0 {
        return Ok(());
    }
    log(tx, Action::Created, "match", id, first, &["status"]).await?;
    announce(tx, "match.proposed", id, first, 1, None).await?;
    if may_join {
        merge(tx, id, first, second).await?;
    }
    Ok(())
}

pub async fn announce(
    tx: &mut PgTransaction<'_>,
    kind: &str,
    id: Uuid,
    patient: Uuid,
    version: i32,
    actor: Option<Uuid>,
) -> sqlx::Result<()> {
    let mut data =
        serde_json::json!({ "record_id": id, "patient_id": patient, "version": version });
    if let Some(actor) = actor {
        data["actor_id"] = serde_json::json!(actor);
    }
    platform::publish(
        tx,
        Event {
            id: Uuid::now_v7(),
            kind: kind.into(),
            subject: id,
            at: Utc::now(),
            data,
        },
    )
    .await
}

pub async fn log(
    tx: &mut PgTransaction<'_>,
    action: Action,
    part: &'static str,
    record: Uuid,
    patient: Uuid,
    fields: &[&'static str],
) -> sqlx::Result<()> {
    let actor = Actor {
        person: MPI,
        role: Role::Viewer,
        hospital: None,
        emergency_reason: None,
    };
    log_as(tx, &actor, action, part, record, patient, fields).await
}

pub async fn log_as(
    tx: &mut PgTransaction<'_>,
    actor: &Actor,
    action: Action,
    part: &'static str,
    record: Uuid,
    patient: Uuid,
    fields: &[&'static str],
) -> sqlx::Result<()> {
    let entry = Entry {
        actor,
        action,
        part,
        record,
        patient: Some(patient),
        fields,
        reason: None,
    };
    audit::record(tx, entry).await
}

async fn merge(
    tx: &mut PgTransaction<'_>,
    id: Uuid,
    first: Uuid,
    second: Uuid,
) -> sqlx::Result<()> {
    let (mine, theirs) = (group(tx, first).await?, group(tx, second).await?);
    let sure = mine.iter().all(|x| {
        theirs.iter().all(|y| {
            x.region != y.region
                && matching::score(&x.prepared(), &y.prepared()).verdict == Verdict::Match
        })
    });
    let (a, b): (Vec<Uuid>, Vec<Uuid>) = (
        mine.iter().map(|x| x.patient_id).collect(),
        theirs.iter().map(|x| x.patient_id).collect(),
    );
    let waiting: bool = sqlx::query_scalar(
        "select exists (select 1 from mpi.matches where id <> $1 and \
         ((first_patient_id = any($2) and second_patient_id = any($3)) or \
         (first_patient_id = any($3) and second_patient_id = any($2))))",
    )
    .bind(id)
    .bind(&a)
    .bind(&b)
    .fetch_one(&mut **tx)
    .await?;
    if waiting || !sure {
        return Ok(());
    }
    join(tx, id, first, second, None).await
}

pub async fn join(
    tx: &mut PgTransaction<'_>,
    id: Uuid,
    first: Uuid,
    second: Uuid,
    by: Option<&Actor>,
) -> sqlx::Result<()> {
    let group_of_second: Vec<Uuid> = group(tx, second)
        .await?
        .iter()
        .map(|x| x.patient_id)
        .collect();
    let moved = if group_of_second.contains(&first) {
        vec![]
    } else {
        group_of_second
    };
    let version: i32 = sqlx::query_scalar(
        "update mpi.matches set status = 'joined', version = version + 1, moved = $2, \
         previous_national_id = (select national_id from mpi.records where patient_id = $3), \
         decided_by = $4, decided_at = case when $4::uuid is null then null else now() end \
         where id = $1 returning version",
    )
    .bind(id)
    .bind(&moved)
    .bind(second)
    .bind(by.map(|actor| actor.person))
    .fetch_one(&mut **tx)
    .await?;
    sqlx::query(
        "update mpi.records set national_id = (select national_id from mpi.records \
         where patient_id = $1) where patient_id = any($2)",
    )
    .bind(first)
    .bind(&moved)
    .execute(&mut **tx)
    .await?;
    for patient in moved {
        let entry = log(
            tx,
            Action::Changed,
            "national_id",
            patient,
            patient,
            &["national_id"],
        );
        entry.await?;
    }
    announce(
        tx,
        "match.joined",
        id,
        first,
        version,
        by.map(|actor| actor.person),
    )
    .await
}
