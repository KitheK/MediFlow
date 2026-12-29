use rayon::prelude::*;
use strsim::{damerau_levenshtein, jaro_winkler};

use crate::Prepared;

const FAMILY_WEIGHT: f64 = 0.30;
const GIVEN_WEIGHT: f64 = 0.20;
const BIRTH_WEIGHT: f64 = 0.40;
const ADDRESS_WEIGHT: f64 = 0.10;

const MATCH_AT: f64 = 0.93;
const UNSURE_AT: f64 = 0.80;
const MIN_FAMILY_FOR_MATCH: f64 = 0.90;
const IDENTICAL: f64 = 1.0;
const SAME_ADDRESS: f64 = 0.95;
const BIRTH_EXACT: f64 = 1.0;
const BIRTH_DAY_MONTH_SWAPPED: f64 = 0.85;
const BIRTH_ONE_FIELD_OFF: f64 = 0.6;
const MAX_YEAR_TYPO: i32 = 10;
const ONE_EDIT_NAME: f64 = 0.95;
const MIN_LENGTH_FOR_ONE_EDIT: usize = 3;
const STRONG_NAME: f64 = 0.97;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    Match,
    Unsure,
    NoMatch,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Score {
    pub value: f64,
    pub verdict: Verdict,
}

fn birth_similarity(a: &Prepared, b: &Prepared) -> f64 {
    if (a.year - b.year).abs() > MAX_YEAR_TYPO {
        return 0.0;
    }
    let same = [a.year == b.year, a.month == b.month, a.day == b.day];
    match same.iter().filter(|s| **s).count() {
        3 => BIRTH_EXACT,
        2 => BIRTH_ONE_FIELD_OFF,
        1 if a.year == b.year && a.month == b.day && a.day == b.month => BIRTH_DAY_MONTH_SWAPPED,
        _ => 0.0,
    }
}

fn word_similarity(a: &str, b: &str) -> f64 {
    if a.is_empty() || b.is_empty() {
        return 0.0;
    }
    if a == b {
        return IDENTICAL;
    }
    let base = jaro_winkler(a, b);
    if base < ONE_EDIT_NAME
        && a.chars().count() >= MIN_LENGTH_FOR_ONE_EDIT
        && damerau_levenshtein(a, b) <= 1
    {
        return ONE_EDIT_NAME;
    }
    base
}

fn name_similarity(a: &Prepared, b: &Prepared) -> (f64, f64) {
    let straight = (
        word_similarity(&a.family, &b.family),
        word_similarity(&a.given, &b.given),
    );
    if straight.0 >= STRONG_NAME && straight.1 >= STRONG_NAME {
        return straight;
    }
    let swapped = (
        word_similarity(&a.family, &b.given),
        word_similarity(&a.given, &b.family),
    );
    if swapped.0 + swapped.1 > straight.0 + straight.1 {
        swapped
    } else {
        straight
    }
}

fn address_similarity(a: &Prepared, b: &Prepared) -> f64 {
    if a.address.is_empty() || b.address.is_empty() {
        return 0.0;
    }
    jaro_winkler(&a.address, &b.address)
}

pub fn score(a: &Prepared, b: &Prepared) -> Score {
    let birth = birth_similarity(a, b);
    if birth == 0.0 {
        return Score {
            value: 0.0,
            verdict: Verdict::NoMatch,
        };
    }
    let (family, given) = name_similarity(a, b);
    let address = address_similarity(a, b);
    let value = FAMILY_WEIGHT * family
        + GIVEN_WEIGHT * given
        + BIRTH_WEIGHT * birth
        + ADDRESS_WEIGHT * address;
    let families_agree = family >= MIN_FAMILY_FOR_MATCH;
    let possible_twins = families_agree && birth == BIRTH_EXACT && address >= SAME_ADDRESS;
    let verdict = if families_agree && given == IDENTICAL && value >= MATCH_AT {
        Verdict::Match
    } else if possible_twins || value >= UNSURE_AT {
        Verdict::Unsure
    } else {
        Verdict::NoMatch
    };
    Score { value, verdict }
}

pub fn score_pairs(records: &[Prepared], pairs: &[(u32, u32)]) -> Vec<Score> {
    pairs
        .par_iter()
        .map(|&(left, right)| score(&records[left as usize], &records[right as usize]))
        .collect()
}
