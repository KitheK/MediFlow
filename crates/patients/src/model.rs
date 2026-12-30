use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub type Problems = Vec<(&'static str, &'static str)>;

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Sex {
    Female,
    Male,
    Other,
    Unknown,
}

impl Sex {
    pub fn from_word(word: &str) -> Sex {
        match word {
            "female" => Sex::Female,
            "male" => Sex::Male,
            "other" => Sex::Other,
            _ => Sex::Unknown,
        }
    }

    pub fn word(self) -> &'static str {
        match self {
            Sex::Female => "female",
            Sex::Male => "male",
            Sex::Other => "other",
            Sex::Unknown => "unknown",
        }
    }
}

pub fn required(field: &'static str, value: &mut String, longest: usize, problems: &mut Problems) {
    *value = value.trim().to_string();
    if value.is_empty() {
        problems.push((field, "required"));
    } else if value.chars().count() > longest {
        problems.push((field, "too_long"));
    }
}

pub fn optional(
    field: &'static str,
    value: &mut Option<String>,
    longest: Option<usize>,
    problems: &mut Problems,
) {
    *value = value
        .take()
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty());
    let Some(text) = value else { return };
    if longest.is_some_and(|longest| text.chars().count() > longest) {
        problems.push((field, "too_long"));
    }
    if field == "email" && (!text.contains('@') || text.contains(char::is_whitespace)) {
        problems.push((field, "invalid"));
    }
}

pub fn today_furthest_ahead(now: DateTime<Utc>) -> NaiveDate {
    (now + Duration::hours(14)).date_naive()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewPatient {
    pub first_name: String,
    pub last_name: String,
    pub birth_date: NaiveDate,
    pub sex: Sex,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub address: Option<String>,
    #[serde(default)]
    pub insurance_provider: Option<String>,
    #[serde(default)]
    pub insurance_number: Option<String>,
    #[serde(default)]
    pub medical_record_number: Option<String>,
    #[serde(default)]
    pub confirm_duplicate: bool,
}

impl NewPatient {
    pub fn check(&mut self) -> Problems {
        let mut problems = Vec::new();
        required("first_name", &mut self.first_name, 100, &mut problems);
        required("last_name", &mut self.last_name, 100, &mut problems);
        let future = self.birth_date > today_furthest_ahead(Utc::now());
        problems.extend(future.then_some(("birth_date", "in_the_future")));
        optional("phone", &mut self.phone, Some(20), &mut problems);
        optional("email", &mut self.email, None, &mut problems);
        optional("address", &mut self.address, None, &mut problems);
        let provider = &mut self.insurance_provider;
        optional("insurance_provider", provider, Some(100), &mut problems);
        let number = &mut self.insurance_number;
        optional("insurance_number", number, Some(50), &mut problems);
        let record_number = &mut self.medical_record_number;
        optional(
            "medical_record_number",
            record_number,
            Some(50),
            &mut problems,
        );
        problems
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct Patient {
    pub id: Uuid,
    pub version: i32,
    pub first_name: String,
    pub last_name: String,
    pub birth_date: NaiveDate,
    pub sex: String,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub address: Option<String>,
    pub insurance_provider: Option<String>,
    pub insurance_number: Option<String>,
    pub medical_record_number: Option<String>,
    pub archived: bool,
    pub created_at: DateTime<Utc>,
    pub changed_at: DateTime<Utc>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Search {
    #[serde(default)]
    pub first_name: Option<String>,
    #[serde(default)]
    pub last_name: Option<String>,
    #[serde(default)]
    pub birth_date: Option<NaiveDate>,
    #[serde(default)]
    pub medical_record_number: Option<String>,
    #[serde(default)]
    pub include_archived: bool,
}

fn prefix(field: &'static str, value: &mut Option<String>, cap: usize, problems: &mut Problems) {
    *value = value
        .take()
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty());
    if value
        .as_ref()
        .is_some_and(|text| text.chars().count() > cap)
    {
        problems.push((field, "too_long"));
    }
}

impl Search {
    pub fn check(&mut self) -> Problems {
        let mut problems = Vec::new();
        prefix("first_name", &mut self.first_name, 100, &mut problems);
        prefix("last_name", &mut self.last_name, 100, &mut problems);
        prefix(
            "medical_record_number",
            &mut self.medical_record_number,
            50,
            &mut problems,
        );
        if problems.is_empty()
            && self.first_name.is_none()
            && self.last_name.is_none()
            && self.birth_date.is_none()
            && self.medical_record_number.is_none()
        {
            problems.push(("search", "required"));
        }
        problems
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct Summary {
    pub id: Uuid,
    pub version: i32,
    pub first_name: String,
    pub last_name: String,
    pub birth_date: NaiveDate,
    pub medical_record_number: Option<String>,
    pub archived: bool,
}

pub fn present<'de, D, T>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Change {
    pub version: i32,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub birth_date: Option<NaiveDate>,
    pub sex: Option<Sex>,
    #[serde(default, deserialize_with = "present")]
    pub phone: Option<Option<String>>,
    #[serde(default, deserialize_with = "present")]
    pub email: Option<Option<String>>,
    #[serde(default, deserialize_with = "present")]
    pub address: Option<Option<String>>,
    #[serde(default, deserialize_with = "present")]
    pub insurance_provider: Option<Option<String>>,
    #[serde(default, deserialize_with = "present")]
    pub insurance_number: Option<Option<String>>,
    #[serde(default, deserialize_with = "present")]
    pub medical_record_number: Option<Option<String>>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Archive {
    pub version: i32,
}

impl Change {
    pub fn merged(self, now: &Patient) -> NewPatient {
        NewPatient {
            first_name: self.first_name.unwrap_or_else(|| now.first_name.clone()),
            last_name: self.last_name.unwrap_or_else(|| now.last_name.clone()),
            birth_date: self.birth_date.unwrap_or(now.birth_date),
            sex: self.sex.unwrap_or_else(|| Sex::from_word(&now.sex)),
            phone: self.phone.unwrap_or_else(|| now.phone.clone()),
            email: self.email.unwrap_or_else(|| now.email.clone()),
            address: self.address.unwrap_or_else(|| now.address.clone()),
            insurance_provider: self
                .insurance_provider
                .unwrap_or_else(|| now.insurance_provider.clone()),
            insurance_number: self
                .insurance_number
                .unwrap_or_else(|| now.insurance_number.clone()),
            medical_record_number: self
                .medical_record_number
                .unwrap_or_else(|| now.medical_record_number.clone()),
            confirm_duplicate: false,
        }
    }
}

impl NewPatient {
    pub fn differences(&self, now: &Patient) -> Vec<&'static str> {
        let same = [
            ("first_name", self.first_name == now.first_name),
            ("last_name", self.last_name == now.last_name),
            ("birth_date", self.birth_date == now.birth_date),
            ("sex", self.sex.word() == now.sex),
            ("phone", self.phone == now.phone),
            ("email", self.email == now.email),
            ("address", self.address == now.address),
            (
                "insurance_provider",
                self.insurance_provider == now.insurance_provider,
            ),
            (
                "insurance_number",
                self.insurance_number == now.insurance_number,
            ),
            (
                "medical_record_number",
                self.medical_record_number == now.medical_record_number,
            ),
        ];
        same.into_iter()
            .filter(|(_, same)| !same)
            .map(|(field, _)| field)
            .collect()
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct Matching {
    pub id: Uuid,
    pub version: i32,
    pub first_name: String,
    pub last_name: String,
    pub birth_date: NaiveDate,
    pub sex: String,
    pub address: Option<String>,
    pub phone: Option<String>,
    pub email: Option<String>,
}
