mod key;

use matching::{Prepared, Verdict, score};

#[test]
fn wrong_matches_are_under_one_in_ten_thousand() {
    let key = key::build(7);
    let wrong = key
        .different
        .iter()
        .filter(|(a, b)| score(&Prepared::new(a), &Prepared::new(b)).verdict == Verdict::Match)
        .count();
    assert!(key.different.len() >= 100_000);
    assert!(
        (wrong as f64) / (key.different.len() as f64) < 1.0 / 10_000.0,
        "{wrong} wrong matches in {}",
        key.different.len()
    );
}

#[test]
fn missed_matches_are_under_two_percent() {
    let key = key::build(7);
    let missed = key
        .same
        .iter()
        .filter(|(a, b)| score(&Prepared::new(a), &Prepared::new(b)).verdict != Verdict::Match)
        .count();
    assert!(key.same.len() >= 20_000);
    assert!(
        (missed as f64) / (key.same.len() as f64) < 0.02,
        "{missed} missed of {}",
        key.same.len()
    );
}

#[test]
fn a_different_seed_gives_the_same_quality() {
    let key = key::build(1234);
    let wrong = key
        .different
        .iter()
        .filter(|(a, b)| score(&Prepared::new(a), &Prepared::new(b)).verdict == Verdict::Match)
        .count();
    let missed = key
        .same
        .iter()
        .filter(|(a, b)| score(&Prepared::new(a), &Prepared::new(b)).verdict != Verdict::Match)
        .count();
    assert!((wrong as f64) / (key.different.len() as f64) < 1.0 / 10_000.0);
    assert!((missed as f64) / (key.same.len() as f64) < 0.02);
}
