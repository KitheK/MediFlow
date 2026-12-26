use chrono::{DateTime, Utc};
use ed25519_dalek::{SigningKey, VerifyingKey};
use uuid::Uuid;

use crate::BadCode;

pub struct CarePermission {
    pub id: Uuid,
    pub appointment: Uuid,
    pub patient: Uuid,
    pub staff: Uuid,
    pub hospital: Uuid,
    pub procedure: String,
    pub expires: DateTime<Utc>,
}

pub fn sign(_permission: &CarePermission, _key: &SigningKey) -> String {
    unimplemented!("permissions cannot be signed yet")
}

pub fn open(
    _signed: &str,
    _key: &VerifyingKey,
    _staff: Uuid,
    _now: DateTime<Utc>,
) -> Result<CarePermission, BadCode> {
    Err(BadCode::Forged)
}
