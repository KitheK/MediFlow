use access::{Actor, Denied, Role, Service, allow, allow_service};
use audit::{Action, Entry};
use axum::{Router, extract::FromRequestParts, http::StatusCode};
use cache::{Cache, Key};
use chrono::{DateTime, Utc};
use core_service::MODULES;
use ed25519_dalek::{SigningKey, VerifyingKey};
use pass_code::{BadCode, CarePermission, Parsed, code_at, open, parse, sign, verify};
use platform::{App, Event};
use sqlx::{PgPool, PgTransaction, migrate::Migrator};
use uuid::Uuid;

fn sendable<T: Send>(value: T) -> T {
    value
}

fn extractor<T: FromRequestParts<App, Rejection = StatusCode>>() {}

#[expect(dead_code)]
fn app(db: PgPool, region: &'static str, cache: Cache, pass_key: VerifyingKey) -> App {
    App {
        db,
        region,
        cache,
        pass_key,
    }
    .clone()
}

#[expect(dead_code)]
async fn publish(tx: &mut PgTransaction<'_>, id: Uuid, at: DateTime<Utc>) -> sqlx::Result<()> {
    let event = Event {
        id,
        kind: String::new(),
        subject: id,
        at,
        data: serde_json::Value::Null,
    };
    sendable(platform::publish(tx, event)).await
}

#[expect(dead_code)]
async fn record(tx: &mut PgTransaction<'_>, id: Uuid, reason: &str) -> sqlx::Result<()> {
    let actor = Actor {
        person: id,
        role: Role::Patient,
        hospital: Some(id),
        emergency_reason: Some(String::new()),
    };
    let entry = Entry {
        actor: &actor,
        action: Action::Viewed,
        part: "patients",
        record: id,
        patient: Some(id),
        fields: &["phone"],
        reason: Some(reason),
    };
    sendable(audit::record(tx, entry)).await
}

#[expect(dead_code)]
async fn cached(cache: &Cache, id: Uuid) -> anyhow::Result<bool> {
    let load = async { Ok(vec![String::new()]) };
    let _: Vec<String> = sendable(cache.get_or(Key::Departments(id), load)).await?;
    let () = sendable(cache.forget(Key::Dashboard(id))).await;
    Ok(sendable(cache.allow("who", 100_u32)).await)
}

#[expect(dead_code)]
async fn handled(app: &App, event: &Event) -> anyhow::Result<()> {
    for module in MODULES {
        let _: Router<App> = (module.router)();
        let _: &'static Migrator = module.migrator;
        sendable((module.on_event)(app, event)).await?;
    }
    Ok(())
}

#[expect(dead_code)]
fn named(role: Role, action: Action, bad: BadCode) {
    match role {
        Role::Patient
        | Role::Nurse
        | Role::Doctor
        | Role::Manager
        | Role::Analyst
        | Role::Viewer
        | Role::Admin => {}
    }
    match action {
        Action::Viewed | Action::Created | Action::Changed | Action::Archived | Action::Refused => {
        }
    }
    match bad {
        BadCode::Malformed | BadCode::Expired | BadCode::Forged => {}
    }
}

#[expect(dead_code)]
fn permission(id: Uuid, expires: DateTime<Utc>) -> CarePermission {
    CarePermission {
        id,
        appointment: id,
        patient: id,
        staff: id,
        hospital: id,
        procedure: String::new(),
        expires,
    }
}

#[expect(dead_code)]
fn parsed(code: &Parsed) -> ([u8; 16], u64) {
    (code.pass, code.step)
}

#[test]
fn the_shared_interfaces_are_the_ones_in_the_plan() {
    extractor::<Actor>();
    extractor::<Service>();
    let _ = Service {
        name: String::new(),
    };
    let _: fn(&Actor, &'static str, Option<Uuid>) -> Result<(), Denied> = allow;
    let _: fn(&Service, &'static str) -> Result<(), Denied> = allow_service;
    let _: fn(&[u8; 16], &[u8; 32], u64) -> String = code_at;
    let _: fn(&str) -> Result<Parsed, BadCode> = parse;
    let _: fn(&Parsed, &[u8; 32], u64) -> Result<(), BadCode> = verify;
    let _: fn(&CarePermission, &SigningKey) -> String = sign;
    let _: fn(&str, &VerifyingKey, Uuid, DateTime<Utc>) -> Result<CarePermission, BadCode> = open;
}
