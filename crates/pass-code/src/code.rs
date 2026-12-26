#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BadCode {
    Malformed,
    Expired,
    Forged,
}

pub struct Parsed {
    pub pass: [u8; 16],
    pub step: u64,
    #[expect(dead_code)]
    tag: [u8; 16],
}

pub fn code_at(_pass: &[u8; 16], _secret: &[u8; 32], _unix_seconds: u64) -> String {
    unimplemented!("pass codes cannot be made yet")
}

pub fn parse(_code: &str) -> Result<Parsed, BadCode> {
    Err(BadCode::Malformed)
}

pub fn verify(_code: &Parsed, _secret: &[u8; 32], _unix_seconds: u64) -> Result<(), BadCode> {
    Err(BadCode::Forged)
}
