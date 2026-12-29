use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use hmac::{Hmac, KeyInit, Mac};
use sha2::Sha256;
use subtle::ConstantTimeEq;

const PREFIX: &str = "MFP1";
const STEP_SECONDS: u64 = 30;
const STEPS_EITHER_SIDE: u64 = 1;
const PART_LENGTH: usize = 22;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BadCode {
    Malformed,
    Expired,
    Forged,
}

pub struct Parsed {
    pub pass: [u8; 16],
    pub step: u64,
    tag: [u8; 16],
}

fn encode_pass(pass: &[u8; 16]) -> String {
    URL_SAFE_NO_PAD.encode(pass)
}

fn tag_for(pass: &[u8; 16], step: u64, secret: &[u8; 32]) -> [u8; 16] {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret).expect("any key length is accepted");
    mac.update(format!("{PREFIX}.{}.{step}", encode_pass(pass)).as_bytes());
    let full = mac.finalize().into_bytes();
    let mut tag = [0u8; 16];
    tag.copy_from_slice(&full[..16]);
    tag
}

fn decode_part(part: &str) -> Result<[u8; 16], BadCode> {
    if part.len() != PART_LENGTH {
        return Err(BadCode::Malformed);
    }
    let bytes = URL_SAFE_NO_PAD
        .decode(part)
        .map_err(|_| BadCode::Malformed)?;
    <[u8; 16]>::try_from(bytes.as_slice()).map_err(|_| BadCode::Malformed)
}

pub fn code_at(pass: &[u8; 16], secret: &[u8; 32], unix_seconds: u64) -> String {
    let step = unix_seconds / STEP_SECONDS;
    let tag = tag_for(pass, step, secret);
    format!(
        "{PREFIX}.{}.{step}.{}",
        encode_pass(pass),
        URL_SAFE_NO_PAD.encode(tag)
    )
}

pub fn parse(code: &str) -> Result<Parsed, BadCode> {
    let parts: Vec<&str> = code.split('.').collect();
    let [prefix, pass, step, tag] = parts.as_slice() else {
        return Err(BadCode::Malformed);
    };
    if *prefix != PREFIX {
        return Err(BadCode::Malformed);
    }
    let step_is_plain = !step.is_empty()
        && step.len() <= 20
        && step.bytes().all(|b| b.is_ascii_digit())
        && (step.len() == 1 || !step.starts_with('0'));
    if !step_is_plain {
        return Err(BadCode::Malformed);
    }
    Ok(Parsed {
        pass: decode_part(pass)?,
        step: step.parse().map_err(|_| BadCode::Malformed)?,
        tag: decode_part(tag)?,
    })
}

pub fn verify(code: &Parsed, secret: &[u8; 32], unix_seconds: u64) -> Result<(), BadCode> {
    let expected = tag_for(&code.pass, code.step, secret);
    if !bool::from(expected.ct_eq(&code.tag)) {
        return Err(BadCode::Forged);
    }
    let now = unix_seconds / STEP_SECONDS;
    if now.abs_diff(code.step) > STEPS_EITHER_SIDE {
        return Err(BadCode::Expired);
    }
    Ok(())
}
