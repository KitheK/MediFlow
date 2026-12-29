mod key;

use matching::{Prepared, Record, Verdict, score};

fn share(pairs: &[(Record, Record)], verdict: Verdict) -> f64 {
    let found = pairs
        .iter()
        .filter(|(a, b)| score(&Prepared::new(a), &Prepared::new(b)).verdict == verdict)
        .count();
    found as f64 / pairs.len() as f64
}

fn check(seed: u64) {
    let key = key::build(seed);
    assert!(key.different.len() >= 100_000);
    assert!(key.same.len() >= 20_000);
    let wrong = share(&key.different, Verdict::Match);
    let missed = share(&key.same, Verdict::NoMatch);
    let left_to_a_person = share(&key.same, Verdict::Unsure);
    println!("seed {seed}: wrong {wrong}, missed {missed}, left to a person {left_to_a_person}");
    assert!(wrong < 1.0 / 10_000.0, "wrong {wrong}");
    assert!(missed < 0.02, "missed {missed}");
    assert!(left_to_a_person < 0.20, "left to a person {left_to_a_person}");
}

#[test]
fn the_answer_key_meets_the_targets() {
    check(7);
}

#[test]
fn a_different_seed_gives_the_same_quality() {
    check(1234);
}
