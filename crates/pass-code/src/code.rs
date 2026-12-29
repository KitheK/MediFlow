use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use hmac::{Hmac, KeyInit, Mac};
use sha2::Sha256;
use subtle::ConstantTimeEq;

const PREFIX: &str = "MFP1";
const STEP_SECONDS: u64 = 30;
const TAG_BYTES: usize = 16;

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

fn tag_for(pass_text: &str, step: u64, secret: &[u8; 32]) -> [u8; TAG_BYTES] {
    let mut mac = <Hmac<Sha256> as KeyInit>::new_from_slice(secret).expect("any key length works");
    mac.update(format!("{PREFIX}.{pass_text}.{step}").as_bytes());
    let full = mac.finalize().into_bytes();
    let mut tag = [0; TAG_BYTES];
    tag.copy_from_slice(&full[..TAG_BYTES]);
    tag
}

pub fn code_at(pass: &[u8; 16], secret: &[u8; 32], unix_seconds: u64) -> String {
    let step = unix_seconds / STEP_SECONDS;
    let pass_text = URL_SAFE_NO_PAD.encode(pass);
    let tag = URL_SAFE_NO_PAD.encode(tag_for(&pass_text, step, secret));
    format!("{PREFIX}.{pass_text}.{step}.{tag}")
}

fn exact_bytes<const N: usize>(text: &str) -> Option<[u8; N]> {
    let bytes: [u8; N] = URL_SAFE_NO_PAD.decode(text).ok()?.try_into().ok()?;
    (URL_SAFE_NO_PAD.encode(bytes) == text).then_some(bytes)
}

pub fn parse(code: &str) -> Result<Parsed, BadCode> {
    let parts: Vec<&str> = code.split('.').collect();
    let [prefix, pass_text, step_text, tag_text] = parts[..] else {
        return Err(BadCode::Malformed);
    };
    if prefix != PREFIX || !step_text.bytes().all(|b| b.is_ascii_digit()) {
        return Err(BadCode::Malformed);
    }
    let step: u64 = step_text.parse().map_err(|_| BadCode::Malformed)?;
    if step.to_string() != step_text {
        return Err(BadCode::Malformed);
    }
    Ok(Parsed {
        pass: exact_bytes(pass_text).ok_or(BadCode::Malformed)?,
        step,
        tag: exact_bytes(tag_text).ok_or(BadCode::Malformed)?,
    })
}

pub fn verify(code: &Parsed, secret: &[u8; 32], unix_seconds: u64) -> Result<(), BadCode> {
    let pass_text = URL_SAFE_NO_PAD.encode(code.pass);
    let expected = tag_for(&pass_text, code.step, secret);
    if !bool::from(expected.ct_eq(&code.tag)) {
        return Err(BadCode::Forged);
    }
    if (unix_seconds / STEP_SECONDS).abs_diff(code.step) > 1 {
        return Err(BadCode::Expired);
    }
    Ok(())
}
