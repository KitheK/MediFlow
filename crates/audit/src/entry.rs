use access::Actor;
use sqlx::PgTransaction;
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Viewed,
    Created,
    Changed,
    Archived,
    Refused,
}

pub struct Entry<'a> {
    pub actor: &'a Actor,
    pub action: Action,
    pub part: &'static str,
    pub record: Uuid,
    pub patient: Option<Uuid>,
    pub fields: &'a [&'static str],
    pub reason: Option<&'a str>,
}

pub async fn record(_tx: &mut PgTransaction<'_>, _entry: Entry<'_>) -> sqlx::Result<()> {
    Err(sqlx::Error::Protocol(
        "the history cannot be saved yet".into(),
    ))
}
