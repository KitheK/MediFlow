use chrono::{DateTime, NaiveDate, Utc};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

use crate::codes;

pub type Problems = Vec<(&'static str, &'static str)>;

pub const KINDS: [&str; 5] = [
    "condition",
    "procedure",
    "vaccination",
    "test_request",
    "test_result",
];

#[derive(sqlx::FromRow)]
pub struct Entry {
    pub id: Uuid,
    pub patient_id: Uuid,
    pub version: i32,
    pub kind: String,
    pub code_system: String,
    pub code_value: String,
    pub name: String,
    pub on_date: NaiveDate,
    pub author_id: Uuid,
    pub source_type: String,
    pub source_name: Option<String>,
    pub status: String,
    pub severity: Option<String>,
    pub notes: Option<String>,
    pub request_id: Option<Uuid>,
    pub value: Option<String>,
    pub unit: Option<String>,
    pub normal_range: Option<String>,
    pub created_at: DateTime<Utc>,
    pub changed_at: DateTime<Utc>,
}

impl Entry {
    pub fn json(&self) -> Value {
        json!({
            "id": self.id, "version": self.version, "patient_id": self.patient_id,
            "kind": self.kind,
            "code": { "system": self.code_system, "value": self.code_value },
            "name": self.name, "on_date": self.on_date, "author_id": self.author_id,
            "source": { "type": self.source_type, "name": self.source_name },
            "status": self.status, "severity": self.severity, "dose": null,
            "notes": self.notes, "request_id": self.request_id, "value": self.value,
            "unit": self.unit, "normal_range": self.normal_range,
            "created_at": self.created_at, "changed_at": self.changed_at,
        })
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Code {
    pub system: String,
    pub value: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Source {
    #[serde(rename = "type")]
    pub kind: String,
    pub name: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct New {
    pub code: Code,
    pub name: String,
    pub on_date: NaiveDate,
    pub source: Source,
    pub status: Option<String>,
    pub notes: Option<String>,
    pub severity: Option<String>,
    pub dose: Option<String>,
    pub request_id: Option<String>,
    pub value: Option<String>,
    pub unit: Option<String>,
    pub normal_range: Option<String>,
}

const SOURCES: [&str; 5] = ["staff", "patient", "laboratory", "import", "other"];
const STATUSES: [&str; 3] = ["active", "resolved", "entered_in_error"];

fn within(text: &Option<String>, max: usize) -> bool {
    text.as_ref()
        .is_none_or(|text| !text.trim().is_empty() && text.chars().count() <= max)
}

impl New {
    pub fn check(&self, kind: &str) -> Problems {
        let result = kind == "test_result";
        let status = self.status.as_deref().unwrap_or("active");
        let mut bad = Problems::new();
        let mut need = |field, fine: bool| {
            if !fine {
                bad.push((field, "invalid"));
            }
        };
        let Code { system, value } = &self.code;
        need("code", codes::known(kind, system, value));
        need("name", within(&Some(self.name.clone()), 200));
        need("source", SOURCES.contains(&self.source.kind.as_str()));
        need("source", within(&self.source.name, 100));
        need(
            "status",
            STATUSES.contains(&status) && (kind != "test_request" || status == "active"),
        );
        need("notes", within(&self.notes, 1000));
        need("value", !result || self.value.is_some());
        for (field, text, max) in [
            ("severity", &self.severity, 0),
            ("dose", &self.dose, 0),
            ("request_id", &self.request_id, 0),
            ("value", &self.value, 100),
            ("unit", &self.unit, 20),
            ("normal_range", &self.normal_range, 50),
        ] {
            need(field, within(text, max) && (result || text.is_none()));
        }
        bad
    }
}
