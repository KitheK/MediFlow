use chrono::{Datelike, NaiveDate};
use unicode_normalization::UnicodeNormalization;
use uuid::Uuid;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Record {
    pub id: Uuid,
    pub given_name: String,
    pub family_name: String,
    pub birth_date: NaiveDate,
    pub address: String,
}

#[derive(Debug, Clone)]
pub struct Prepared {
    pub id: Uuid,
    pub(crate) given: String,
    pub(crate) family: String,
    pub(crate) address: String,
    pub(crate) year: i32,
    pub(crate) month: u32,
    pub(crate) day: u32,
}

impl Prepared {
    pub fn new(record: &Record) -> Self {
        Self {
            id: record.id,
            given: normalize(&record.given_name),
            family: normalize(&record.family_name),
            address: normalize(&record.address),
            year: record.birth_date.year(),
            month: record.birth_date.month(),
            day: record.birth_date.day(),
        }
    }
}

fn normalize(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut gap = false;
    for c in text.nfd() {
        if c.is_alphanumeric() {
            if gap && !out.is_empty() {
                out.push(' ');
            }
            gap = false;
            out.extend(c.to_lowercase());
        } else if !is_mark(c) {
            gap = true;
        }
    }
    out
}

fn is_mark(c: char) -> bool {
    ('\u{0300}'..='\u{036f}').contains(&c) || c == '\'' || c == '\u{2019}'
}
