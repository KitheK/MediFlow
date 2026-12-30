use chrono::{DateTime, NaiveDate, Utc};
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
    pub fn word(self) -> &'static str {
        match self {
            Sex::Female => "female",
            Sex::Male => "male",
            Sex::Other => "other",
            Sex::Unknown => "unknown",
        }
    }
}

fn required(field: &'static str, value: &mut String, longest: usize, problems: &mut Problems) {
    *value = value.trim().to_string();
    if value.is_empty() {
        problems.push((field, "required"));
    } else if value.chars().count() > longest {
        problems.push((field, "too_long"));
    }
}

fn optional(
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

fn born_in_the_past(birth_date: NaiveDate, problems: &mut Problems) {
    if birth_date > Utc::now().date_naive() {
        problems.push(("birth_date", "in_the_future"));
    }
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
        let mut problems = Problems::new();
        required("first_name", &mut self.first_name, 100, &mut problems);
        required("last_name", &mut self.last_name, 100, &mut problems);
        born_in_the_past(self.birth_date, &mut problems);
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
