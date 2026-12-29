use access::Actor;
use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::{PgExecutor, PgTransaction};
use uuid::Uuid;

const NEVER_RECORDED: [&str; 5] = ["password", "passcode", "secret", "token", "code"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Viewed,
    Created,
    Changed,
    Archived,
    Refused,
}

impl Action {
    fn word(self) -> &'static str {
        match self {
            Action::Viewed => "viewed",
            Action::Created => "created",
            Action::Changed => "changed",
            Action::Archived => "archived",
            Action::Refused => "refused",
        }
    }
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

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct Logged {
    #[serde(skip)]
    pub position: i64,
    pub id: Uuid,
    pub at: DateTime<Utc>,
    pub person: Uuid,
    pub role: String,
    pub action: String,
    pub part: String,
    pub record: Uuid,
    pub patient: Option<Uuid>,
    pub fields: Vec<String>,
    pub reason: Option<String>,
    pub emergency: bool,
}

fn holds_a_secret(field: &str) -> bool {
    let field = field.to_lowercase();
    NEVER_RECORDED.iter().any(|word| field.contains(word))
}

fn looks_like_a_secret(word: &str) -> bool {
    let digits = word.chars().filter(char::is_ascii_digit).count();
    digits >= 6 || (digits > 0 && word.chars().any(char::is_alphabetic))
}

fn without_secrets(text: &str) -> String {
    text.split_whitespace()
        .map(|word| {
            if looks_like_a_secret(word) {
                "[removed]"
            } else {
                word
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn emergency_text(text: &str) -> String {
    let lower = text.to_lowercase();
    if ["password", "passcode", "secret", "token"]
        .iter()
        .any(|word| lower.contains(word))
    {
        return "[removed]".into();
    }
    without_secrets(text)
}

pub async fn record(tx: &mut PgTransaction<'_>, entry: Entry<'_>) -> sqlx::Result<()> {
    if entry.fields.iter().any(|field| holds_a_secret(field))
        || entry.reason.is_some_and(holds_a_secret)
    {
        return Err(sqlx::Error::Protocol(
            "the history never names a password or a code".into(),
        ));
    }
    let role = format!("{:?}", entry.actor.role).to_lowercase();
    let fields: Vec<&str> = entry.fields.to_vec();
    sqlx::query(
        "insert into audit.entries \
         (id, person, role, hospital, action, part, record, patient, fields, reason, emergency_reason) \
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
    )
    .bind(Uuid::now_v7())
    .bind(entry.actor.person)
    .bind(role)
    .bind(entry.actor.hospital)
    .bind(entry.action.word())
    .bind(entry.part)
    .bind(entry.record)
    .bind(entry.patient)
    .bind(fields)
    .bind(entry.reason.map(without_secrets))
    .bind(entry.actor.emergency_reason.as_deref().map(emergency_text))
    .execute(&mut **tx)
    .await?;
    Ok(())
}

pub async fn recent(
    db: impl PgExecutor<'_>,
    record: Uuid,
    hospital: Uuid,
    after: Option<i64>,
    limit: i64,
) -> sqlx::Result<Vec<Logged>> {
    sqlx::query_as(
        "select position, id, at, person, role, action, part, record, patient, fields, reason, \
         emergency_reason is not null as emergency \
         from audit.entries where record = $1 and hospital = $2 \
         and ($3::bigint is null or position < $3) \
         order by position desc limit $4",
    )
    .bind(record)
    .bind(hospital)
    .bind(after)
    .bind(limit.clamp(1, 200))
    .fetch_all(db)
    .await
}
