#![allow(dead_code)]

use chrono::{Datelike, NaiveDate};
use matching::Record;
use uuid::Uuid;

const GIVEN: [&str; 40] = [
    "Maria", "Jonas", "Aisha", "Tomas", "Elena", "Pavel", "Noor", "Lucas", "Sofia", "Omar",
    "Ingrid", "Mateo", "Hana", "Viktor", "Leila", "Samuel", "Chiara", "Dmitri", "Amara", "Felix",
    "Rosa", "Hugo", "Yara", "Emil", "Nadia", "Oskar", "Priya", "Karl", "Zoe", "Ivan", "Marta",
    "Rafael", "Selma", "Bruno", "Greta", "Idris", "Olga", "Anton", "Lina", "Cyrus",
];

const FAMILY: [&str; 40] = [
    "Novak",
    "Haddad",
    "Lindqvist",
    "Okafor",
    "Moreau",
    "Petrov",
    "Santos",
    "Kowalski",
    "Rahman",
    "Fischer",
    "Costa",
    "Andersen",
    "Yilmaz",
    "Silva",
    "Horvat",
    "Nakamura",
    "Duarte",
    "Bergman",
    "Mensah",
    "Varga",
    "Ricci",
    "Jansen",
    "Popescu",
    "Larsen",
    "Soto",
    "Weber",
    "Ivanov",
    "Khan",
    "Lopez",
    "Muller",
    "Ferreira",
    "Nielsen",
    "Dumont",
    "Kaya",
    "Romano",
    "Svensson",
    "Aziz",
    "Walker",
    "Brandt",
    "Cohen",
];

const STREET: [&str; 20] = [
    "Birch", "Harbour", "Mill", "Station", "Orchard", "Linden", "Church", "Meadow", "River",
    "Hill", "Garden", "Market", "Park", "Cedar", "Bridge", "Forest", "School", "Lake", "Rose",
    "Willow",
];

const TOWN: [&str; 12] = [
    "Aldwick",
    "Brenton",
    "Carrow",
    "Dunmore",
    "Eastvale",
    "Fairhaven",
    "Glenmere",
    "Hartley",
    "Ivybridge",
    "Kestrel",
    "Lowmarsh",
    "Northby",
];

pub struct Key {
    pub same: Vec<(Record, Record)>,
    pub different: Vec<(Record, Record)>,
}

pub const HARD: usize = 40_000;

struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }

    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }

    fn pick<'a>(&mut self, items: &[&'a str]) -> &'a str {
        items[self.below(items.len())]
    }
}

fn new_person(rng: &mut Rng) -> Record {
    let days = rng.below(365 * 100) as i64;
    Record {
        id: Uuid::now_v7(),
        given_name: rng.pick(&GIVEN).to_string(),
        family_name: rng.pick(&FAMILY).to_string(),
        birth_date: NaiveDate::from_ymd_opt(1925, 1, 1).unwrap() + chrono::Days::new(days as u64),
        address: new_address(rng),
    }
}

fn new_address(rng: &mut Rng) -> String {
    format!(
        "{} {} Street, {}",
        1 + rng.below(120),
        rng.pick(&STREET),
        rng.pick(&TOWN)
    )
}

fn typo(rng: &mut Rng, word: &str) -> String {
    let mut chars: Vec<char> = word.chars().collect();
    if chars.len() < 3 {
        return word.to_string();
    }
    let at = 1 + rng.below(chars.len() - 2);
    match rng.below(4) {
        0 => {
            chars.remove(at);
        }
        1 => chars.swap(at, at + 1),
        2 => chars[at] = (b'a' + rng.below(26) as u8) as char,
        _ => chars.insert(at, chars[at]),
    }
    chars.into_iter().collect()
}

fn shift_birth(rng: &mut Rng, date: NaiveDate) -> NaiveDate {
    if date.day() <= 12 && date.day() != date.month() && rng.below(2) == 0 {
        return NaiveDate::from_ymd_opt(date.year(), date.day(), date.month()).unwrap();
    }
    let wrong_day = if date.day() > 1 {
        date.day() - 1
    } else {
        date.day() + 1
    };
    NaiveDate::from_ymd_opt(date.year(), date.month(), wrong_day).unwrap_or(date)
}

fn same_person_again(rng: &mut Rng, original: &Record) -> Record {
    let mut copy = Record {
        id: Uuid::now_v7(),
        ..original.clone()
    };
    match rng.below(100) {
        0..=24 => {}
        25..=44 => copy.family_name = typo(rng, &copy.family_name),
        45..=59 => copy.given_name = typo(rng, &copy.given_name),
        60..=67 => {
            copy.given_name = copy.given_name.to_uppercase();
            copy.family_name = copy.family_name.replace('a', "á").replace('e', "é");
        }
        68..=87 => copy.address = new_address(rng),
        88..=91 => {
            copy.address = new_address(rng);
            copy.family_name = typo(rng, &copy.family_name);
        }
        92..=93 => copy.birth_date = shift_birth(rng, copy.birth_date),
        94..=95 => std::mem::swap(&mut copy.given_name, &mut copy.family_name),
        96..=97 => copy.address = typo(rng, &copy.address),
        _ => copy.address = format!(" {} ", copy.address.to_lowercase()),
    }
    copy
}

fn other_person_like(rng: &mut Rng, original: &Record) -> Record {
    let mut other = Record {
        id: Uuid::now_v7(),
        ..new_person(rng)
    };
    match rng.below(6) {
        0 => {
            other.family_name = original.family_name.clone();
            other.address = original.address.clone();
            other.birth_date = original.birth_date + chrono::Days::new(rng.below(5000) as u64 + 30);
        }
        1 => {
            other.family_name = original.family_name.clone();
            other.address = original.address.clone();
            other.birth_date = original.birth_date;
        }
        2 => {
            other.given_name = original.given_name.clone();
            other.family_name = original.family_name.clone();
            other.birth_date =
                original.birth_date - chrono::Days::new(9000 + rng.below(3000) as u64);
            other.address = original.address.clone();
        }
        3 => {
            other.given_name = original.given_name.clone();
            other.family_name = original.family_name.clone();
        }
        4 => {
            other.family_name = original.family_name.clone();
            other.address = original.address.clone();
            other.birth_date = original.birth_date;
            other.given_name = original.given_name.clone();
            while other.given_name == original.given_name {
                other.given_name = typo(rng, &original.given_name);
            }
        }
        _ => other.birth_date = original.birth_date,
    }
    if other.given_name == original.given_name
        && other.family_name == original.family_name
        && other.birth_date == original.birth_date
    {
        other.birth_date = other.birth_date + chrono::Days::new(400);
    }
    other
}

pub fn build(seed: u64) -> Key {
    let mut rng = Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
    let mut same = Vec::new();
    let mut different = Vec::new();
    for _ in 0..25_000 {
        let person = new_person(&mut rng);
        same.push((person.clone(), same_person_again(&mut rng, &person)));
    }
    for _ in 0..80_000 {
        different.push((new_person(&mut rng), new_person(&mut rng)));
    }
    for _ in 0..HARD {
        let person = new_person(&mut rng);
        let other = other_person_like(&mut rng, &person);
        different.push((person, other));
    }
    Key { same, different }
}
