use pass_code::{BadCode, code_at, parse, verify};
use serde_json::Value;

fn vectors() -> Value {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../contracts/vectors/pass-code.json"
    );
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

fn bytes<const N: usize>(hex_text: &str) -> [u8; N] {
    let mut out = [0u8; N];
    for (i, byte) in out.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&hex_text[i * 2..i * 2 + 2], 16).unwrap();
    }
    out
}

fn keys() -> ([u8; 16], [u8; 32]) {
    let v = vectors();
    (
        bytes(v["pass_id_hex"].as_str().unwrap()),
        bytes(v["secret_hex"].as_str().unwrap()),
    )
}

fn check(code: &str, now: u64, secret: &[u8; 32]) -> Result<(), BadCode> {
    verify(&parse(code)?, secret, now)
}

#[test]
fn both_values_in_the_plan_match_exactly() {
    let (pass, secret) = keys();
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
fn every_shared_valid_value_is_made_and_accepted() {
    let (pass, secret) = keys();
    for case in vectors()["valid"].as_array().unwrap() {
        let now = case["unix_seconds"].as_u64().unwrap();
        let code = case["code"].as_str().unwrap();
        assert_eq!(code_at(&pass, &secret, now), code);
        let parsed = parse(code).unwrap();
        assert_eq!(parsed.pass, pass);
        assert_eq!(parsed.step, now / 30);
        assert_eq!(verify(&parsed, &secret, now), Ok(()));
    }
}

#[test]
fn the_shared_timing_cases_give_the_same_answers() {
    let (_, secret) = keys();
    for case in vectors()["checked_at"].as_array().unwrap() {
        let expected = match case["result"].as_str().unwrap() {
            "ok" => Ok(()),
            "expired" => Err(BadCode::Expired),
            other => panic!("unknown result {other}"),
        };
        let now = case["unix_seconds"].as_u64().unwrap();
        assert_eq!(
            check(case["code"].as_str().unwrap(), now, &secret),
            expected,
            "{case}"
        );
    }
}

#[test]
fn a_code_from_90_seconds_ago_is_refused() {
    let (pass, secret) = keys();
    let code = code_at(&pass, &secret, 1798700400);
    assert_eq!(
        check(&code, 1798700400 + 90, &secret),
        Err(BadCode::Expired)
    );
}

#[test]
fn a_code_from_the_next_step_is_accepted() {
    let (pass, secret) = keys();
    let code = code_at(&pass, &secret, 1798700430);
    assert_eq!(check(&code, 1798700400, &secret), Ok(()));
}

#[test]
fn the_shared_malformed_values_are_refused() {
    for code in vectors()["malformed"].as_array().unwrap() {
        assert_eq!(
            parse(code.as_str().unwrap()).err(),
            Some(BadCode::Malformed),
            "{code}"
        );
    }
}

#[test]
fn changing_any_one_character_is_refused() {
    let (pass, secret) = keys();
    let now = 1798700400;
    let code = code_at(&pass, &secret, now);
    let swaps: Vec<char> = ('A'..='Z')
        .chain('a'..='z')
        .chain('0'..='9')
        .chain(['-', '_', '.', ' ', '=', '+', '/'])
        .collect();
    for index in 0..code.len() {
        for &swap in &swaps {
            let mut chars: Vec<char> = code.chars().collect();
            if chars[index] == swap {
                continue;
            }
            chars[index] = swap;
            let changed: String = chars.into_iter().collect();
            assert!(check(&changed, now, &secret).is_err(), "{changed}");
        }
    }
}

#[test]
fn a_wrong_secret_is_forged() {
    let (pass, _) = keys();
    let code = code_at(&pass, &[9; 32], 1798700400);
    assert_eq!(check(&code, 1798700400, &keys().1), Err(BadCode::Forged));
}

#[test]
fn a_code_is_accepted_only_within_one_step_either_side() {
    let (pass, secret) = keys();
    let code = code_at(&pass, &secret, 3000);
    assert_eq!(check(&code, 3000 - 30, &secret), Ok(()));
    assert_eq!(check(&code, 3000 + 59, &secret), Ok(()));
    assert_eq!(check(&code, 3000 + 60, &secret), Err(BadCode::Expired));
    assert_eq!(check(&code, 0, &secret), Err(BadCode::Expired));
}
