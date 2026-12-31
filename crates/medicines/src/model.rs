use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::types::Json;
use uuid::Uuid;

pub type Problems = Vec<(&'static str, &'static str)>;

pub const KINDS: [&str; 3] = ["allergy", "medicine", "safety_note"];
pub const NKA: &str = "NKA";
const NO_KNOWN_ALLERGIES: &str = "No known allergies";

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Code {
    pub system: String,
    pub value: String,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Source {
    #[serde(rename = "type")]
    pub kind: String,
    pub name: Option<String>,
}

#[derive(Deserialize)]
pub struct NewEntry {
    pub code: Code,
    pub name: String,
    pub on_date: NaiveDate,
    pub source: Source,
    pub status: Option<String>,
    #[serde(default)]
    pub severity: Option<String>,
    #[serde(default)]
    pub dose: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
    #[serde(flatten)]
    pub others: Map<String, Value>,
}

fn clearable<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Option<String>>, D::Error> {
    Option::<String>::deserialize(deserializer).map(Some)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Change {
    pub version: i32,
    pub name: Option<String>,
    pub on_date: Option<NaiveDate>,
    pub status: Option<String>,
    #[serde(default, deserialize_with = "clearable")]
    pub severity: Option<Option<String>>,
    #[serde(default, deserialize_with = "clearable")]
    pub dose: Option<Option<String>>,
    #[serde(default, deserialize_with = "clearable")]
    pub notes: Option<Option<String>>,
}

impl Change {
    pub fn merge(self, stored: &Row) -> NewEntry {
        NewEntry {
            code: Code {
                system: stored.code.system.clone(),
                value: stored.code.value.clone(),
            },
            name: self.name.unwrap_or_else(|| stored.name.clone()),
            on_date: self.on_date.unwrap_or(stored.on_date),
            source: Source {
                kind: stored.source.kind.clone(),
                name: stored.source.name.clone(),
            },
            status: Some(self.status.unwrap_or_else(|| stored.status.clone())),
            severity: self.severity.unwrap_or_else(|| stored.severity.clone()),
            dose: self.dose.unwrap_or_else(|| stored.dose.clone()),
            notes: self.notes.unwrap_or_else(|| stored.notes.clone()),
            others: Map::new(),
        }
    }
}

impl Row {
    pub fn differs(&self, new: &NewEntry) -> Vec<&'static str> {
        let mut fields = Vec::new();
        let pairs = [
            ("name", self.name != new.name),
            ("on_date", self.on_date != new.on_date),
            ("status", Some(&self.status) != new.status.as_ref()),
            ("severity", self.severity != new.severity),
            ("dose", self.dose != new.dose),
            ("notes", self.notes != new.notes),
        ];
        for (field, changed) in pairs {
            if changed {
                fields.push(field);
            }
        }
        fields
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct Row {
    pub id: Uuid,
    pub version: i32,
    pub patient_id: Uuid,
    pub kind: String,
    pub code: Json<Code>,
    pub name: String,
    pub on_date: NaiveDate,
    pub author_id: Uuid,
    pub source: Json<Source>,
    pub status: String,
    pub severity: Option<String>,
    pub dose: Option<String>,
    pub notes: Option<String>,
    pub created_at: DateTime<Utc>,
    pub changed_at: DateTime<Utc>,
}

fn clean(value: &mut Option<String>, field: &'static str, longest: usize, problems: &mut Problems) {
    *value = value
        .take()
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty());
    if value
        .as_ref()
        .is_some_and(|text| text.chars().count() > longest)
    {
        problems.push((field, "too_long"));
    }
}

impl NewEntry {
    pub fn is_no_known_allergies(&self, kind: &str) -> bool {
        kind == "allergy" && self.code.value == NKA
    }

    pub fn check(&mut self, kind: &str, statuses: &[&str]) -> Problems {
        let mut problems = Vec::new();
        self.name = self.name.trim().to_string();
        self.code.system = self.code.system.trim().to_string();
        self.code.value = self.code.value.trim().to_string();
        self.status.get_or_insert_with(|| "active".into());
        clean(&mut self.dose, "dose", 100, &mut problems);
        clean(&mut self.notes, "notes", 1000, &mut problems);
        clean(&mut self.source.name, "source", 100, &mut problems);
        clean(&mut self.severity, "severity", 10, &mut problems);
        if self.name.is_empty() || self.name.chars().count() > 200 {
            problems.push(("name", "invalid"));
        }
        if kind == "allergy"
            && (self.code.value == NKA) != self.name.eq_ignore_ascii_case(NO_KNOWN_ALLERGIES)
        {
            problems.push(("name", "invalid"));
        }
        if self.code.system.is_empty() || self.code.value.is_empty() {
            problems.push(("code", "required"));
        }
        if self.code.system.chars().count() > 50 || self.code.value.chars().count() > 50 {
            problems.push(("code", "too_long"));
        }
        let severe = ["mild", "moderate", "severe"];
        if self
            .severity
            .as_deref()
            .is_some_and(|word| kind != "allergy" || !severe.contains(&word))
        {
            problems.push(("severity", "invalid"));
        }
        if self.severity.is_some() && self.is_no_known_allergies(kind) {
            problems.push(("severity", "invalid"));
        }
        if self.dose.is_some() && kind != "medicine" {
            problems.push(("dose", "invalid"));
        }
        if !statuses.contains(&self.status.as_deref().unwrap_or("")) {
            problems.push(("status", "invalid"));
        }
        let sources = ["staff", "patient", "laboratory", "import", "other"];
        if !sources.contains(&self.source.kind.as_str()) {
            problems.push(("source", "invalid"));
        }
        if self.others.values().any(|value| !value.is_null()) {
            problems.push(("kind", "invalid"));
        }
        problems
    }
}
