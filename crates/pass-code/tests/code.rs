use pass_code::{BadCode, code_at, parse, verify};
use serde_json::Value;

const VECTORS: &str = include_str!("../../../contracts/vectors/pass-code.json");

fn vectors() -> Value {
    serde_json::from_str(VECTORS).unwrap()
}

fn bytes<const N: usize>(hex_text: &str) -> [u8; N] {
    (0..hex_text.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&hex_text[i..i + 2], 16).unwrap())
        .collect::<Vec<u8>>()
        .try_into()
        .unwrap()
}

fn keys(v: &Value) -> ([u8; 16], [u8; 32]) {
    (
        bytes(v["pass_hex"].as_str().unwrap()),
        bytes(v["secret_hex"].as_str().unwrap()),
    )
}

#[test]
fn both_shared_values_match_exactly() {
    let v = vectors();
    let (pass, secret) = keys(&v);
    for case in v["codes"].as_array().unwrap() {
        let at = case["unix_seconds"].as_u64().unwrap();
        assert_eq!(code_at(&pass, &secret, at), case["code"].as_str().unwrap());
    }
}

#[test]
fn the_plan_values_are_the_ones_in_the_file() {
    let (pass, secret) = keys(&vectors());
    assert_eq!(
        code_at(&pass, &secret, 1798700400),
        "MFP1.AAECAwQFBgcICQoLDA0ODw.59956680.doXjucqxd2UEGt-Op3SYTQ"
    );
    assert_eq!(
        code_at(&pass, &secret, 1798700430),
        "MFP1.AAECAwQFBgcICQoLDA0ODw.59956681.bS1lc6drX8TF8xphFAqznA"
    );
}

#[test]
fn a_made_code_is_accepted_and_parses_back() {
    let (pass, secret) = keys(&vectors());
    let code = code_at(&pass, &secret, 1798700400);
    let parsed = parse(&code).unwrap();
    assert_eq!(parsed.pass, pass);
    assert_eq!(parsed.step, 59956680);
    assert_eq!(verify(&parsed, &secret, 1798700400), Ok(()));
}

#[test]
fn a_code_from_90_seconds_ago_is_refused() {
    let (pass, secret) = keys(&vectors());
    let parsed = parse(&code_at(&pass, &secret, 1798700400)).unwrap();
    assert_eq!(verify(&parsed, &secret, 1798700490), Err(BadCode::Expired));
}

#[test]
fn shared_timing_cases_agree() {
    let v = vectors();
    let (_, secret) = keys(&v);
    for case in v["refused_at"].as_array().unwrap() {
        let parsed = parse(case["code"].as_str().unwrap()).unwrap();
        let at = case["unix_seconds"].as_u64().unwrap();
        assert_eq!(verify(&parsed, &secret, at), Err(BadCode::Expired));
    }
    for case in v["accepted_at"].as_array().unwrap() {
        let parsed = parse(case["code"].as_str().unwrap()).unwrap();
        let at = case["unix_seconds"].as_u64().unwrap();
        assert_eq!(verify(&parsed, &secret, at), Ok(()));
    }
}

#[test]
fn one_step_either_side_is_accepted_and_two_are_not() {
    let (pass, secret) = keys(&vectors());
    let parsed = parse(&code_at(&pass, &secret, 1798700400)).unwrap();
    assert_eq!(verify(&parsed, &secret, 1798700400 - 30), Ok(()));
    assert_eq!(verify(&parsed, &secret, 1798700400 + 59), Ok(()));
    assert_eq!(
        verify(&parsed, &secret, 1798700400 + 60),
        Err(BadCode::Expired)
    );
    assert_eq!(
        verify(&parsed, &secret, 1798700400 - 60),
        Err(BadCode::Expired)
    );
}

#[test]
fn a_wrong_secret_is_forged() {
    let (pass, secret) = keys(&vectors());
    let parsed = parse(&code_at(&pass, &secret, 1798700400)).unwrap();
    assert_eq!(verify(&parsed, &[9; 32], 1798700400), Err(BadCode::Forged));
}

#[test]
fn changing_any_one_character_is_refused() {
    let (pass, secret) = keys(&vectors());
    let now = 1798700400;
    let code = code_at(&pass, &secret, now);
    let alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.+/=";
    let mut tried = 0;
    for (i, original) in code.char_indices() {
        for other in alphabet.chars().filter(|c| *c != original) {
            let mut altered = code.clone();
            altered.replace_range(i..i + 1, &other.to_string());
            let accepted = parse(&altered).and_then(|p| verify(&p, &secret, now));
            assert!(accepted.is_err(), "accepted {altered}");
            tried += 1;
        }
    }
    assert!(tried > 3000);
}

#[test]
fn malformed_text_is_malformed() {
    for text in [
        "",
        "MFP1",
        "MFP1.a.b.c",
        "MFP2.AAECAwQFBgcICQoLDA0ODw.59956680.doXjucqxd2UEGt-Op3SYTQ",
        "MFP1.AAECAwQFBgcICQoLDA0ODw.059956680.doXjucqxd2UEGt-Op3SYTQ",
        "MFP1.AAECAwQFBgcICQoLDA0ODw.+9956680.doXjucqxd2UEGt-Op3SYTQ",
        "MFP1.AAECAwQFBgcICQoLDA0ODw.59956680.doXjucqxd2UEGt-Op3SYTQ.x",
        "MFP1.AAECAwQFBgcICQoLDA0ODw.99999999999999999999.doXjucqxd2UEGt-Op3SYTQ",
        "MFP1.AAECAwQFBgcICQoLDA0ODw.59956680.doXjucqxd2UEGt-Op3SYTR",
    ] {
        assert_eq!(parse(text).err(), Some(BadCode::Malformed), "{text}");
    }
}
