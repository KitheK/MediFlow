use chrono::Utc;
use ed25519_dalek::SigningKey;
use pass_code::{BadCode, open, parse};
use uuid::Uuid;

#[test]
fn every_code_is_refused_until_it_can_be_checked() {
    let code = "MFP1.AAECAwQFBgcICQoLDA0ODw.59956680.doXjucqxd2UEGt-Op3SYTQ";
    assert_eq!(parse(code).err(), Some(BadCode::Malformed));
}

#[test]
fn every_permission_is_refused_until_it_can_be_checked() {
    let key = SigningKey::from_bytes(&[7; 32]).verifying_key();
    let opened = open("a permission", &key, Uuid::now_v7(), Utc::now());
    assert_eq!(opened.err(), Some(BadCode::Forged));
}
