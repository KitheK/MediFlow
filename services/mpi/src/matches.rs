use access::{Actor, Role};
use sqlx::PgTransaction;
use uuid::Uuid;

pub const MPI: Uuid = Uuid::from_u128(0x019b_6c3e_7a00_7000_8000_6d70_6900_0000);

pub async fn open(
    tx: &mut PgTransaction<'_>,
    a: Uuid,
    b: Uuid,
    score: f64,
    join_now: bool,
) -> sqlx::Result<()> {
    let (first, second) = if a < b { (a, b) } else { (b, a) };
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
    if join_now {
        merge(tx, id, first, second).await?;
    }
    let actor = Actor {
        person: MPI,
        role: Role::Viewer,
        hospital: None,
        emergency_reason: None,
    };
    audit::record(
        tx,
        audit::Entry {
            actor: &actor,
            action: audit::Action::Created,
            part: "match",
            record: id,
            patient: Some(first),
            fields: &["status"],
            reason: None,
        },
    )
    .await
}

async fn merge(
    tx: &mut PgTransaction<'_>,
    id: Uuid,
    first: Uuid,
    second: Uuid,
) -> sqlx::Result<()> {
    let numbers: (Uuid, Uuid) = sqlx::query_as(
        "select (select national_id from mpi.records where patient_id = $1), \
         (select national_id from mpi.records where patient_id = $2)",
    )
    .bind(first)
    .bind(second)
    .fetch_one(&mut **tx)
    .await?;
    let moved: Vec<Uuid> = sqlx::query_scalar(
        "update mpi.records set national_id = $1 where national_id = $2 returning patient_id",
    )
    .bind(numbers.0)
    .bind(numbers.1)
    .fetch_all(&mut **tx)
    .await?;
    sqlx::query(
        "update mpi.matches set status = 'joined', version = 2, moved = $2, \
         previous_national_id = $3 where id = $1",
    )
    .bind(id)
    .bind(moved)
    .bind(numbers.1)
    .execute(&mut **tx)
    .await?;
    Ok(())
}
