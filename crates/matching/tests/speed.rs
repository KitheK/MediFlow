mod key;

use std::time::Instant;

use matching::{Prepared, score_pairs};

#[test]
fn a_million_pairs_are_scored_in_under_two_seconds() {
    let key = key::build(21);
    let records: Vec<Prepared> = key
        .same
        .iter()
        .chain(&key.different[key.different.len() - key::HARD..])
        .flat_map(|(a, b)| [Prepared::new(a), Prepared::new(b)])
        .collect();
    let count = records.len() as u32 / 2;
    let pairs: Vec<(u32, u32)> = (0..1_000_000u32)
        .map(|n| (n % count * 2, n % count * 2 + 1))
        .collect();
    let started = Instant::now();
    let scores = score_pairs(&records, &pairs);
    let elapsed = started.elapsed();
    assert_eq!(scores.len(), 1_000_000);
    assert!(elapsed.as_secs_f64() < 2.0, "took {elapsed:?}");
}

#[test]
fn scores_come_back_in_the_order_of_the_pairs() {
    let key = key::build(22);
    let records: Vec<Prepared> = key
        .same
        .iter()
        .take(50)
        .flat_map(|(a, b)| [Prepared::new(a), Prepared::new(b)])
        .collect();
    let pairs: Vec<(u32, u32)> = (0..50u32).map(|n| (n * 2, n * 2 + 1)).collect();
    let scores = score_pairs(&records, &pairs);
    for (n, (left, right)) in pairs.iter().enumerate() {
        let alone = matching::score(&records[*left as usize], &records[*right as usize]);
        assert_eq!(scores[n], alone);
    }
}
