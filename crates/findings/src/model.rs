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

const SEVERITIES: [&str; 3] = ["mild", "moderate", "severe"];
const SOURCES: [&str; 5] = ["staff", "patient", "laboratory", "import", "other"];
const STATUSES: [&str; 3] = ["active", "resolved", "entered_in_error"];

fn within(text: &Option<String>, max: usize) -> bool {
    text.as_ref()
        .is_none_or(|text| !text.trim().is_empty() && text.chars().count() <= max)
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
    pub notes: Option<Option<String>>,
    #[serde(default, deserialize_with = "clearable")]
    pub severity: Option<Option<String>>,
    #[serde(default, deserialize_with = "clearable")]
    pub dose: Option<Option<String>>,
    #[serde(default, deserialize_with = "clearable")]
    pub request_id: Option<Option<String>>,
    #[serde(default, deserialize_with = "clearable")]
    pub value: Option<Option<String>>,
    #[serde(default, deserialize_with = "clearable")]
    pub unit: Option<Option<String>>,
    #[serde(default, deserialize_with = "clearable")]
    pub normal_range: Option<Option<String>>,
}

impl Change {
    pub fn merge(self, stored: &Entry) -> New {
        New {
            code: Code {
                system: stored.code_system.clone(),
                value: stored.code_value.clone(),
            },
            name: self.name.unwrap_or_else(|| stored.name.clone()),
            on_date: self.on_date.unwrap_or(stored.on_date),
            source: Source {
                kind: stored.source_type.clone(),
                name: stored.source_name.clone(),
            },
            status: Some(self.status.unwrap_or_else(|| stored.status.clone())),
            notes: self.notes.unwrap_or_else(|| stored.notes.clone()),
            severity: self.severity.unwrap_or_else(|| stored.severity.clone()),
            dose: self.dose.unwrap_or(None),
            request_id: self
                .request_id
                .unwrap_or_else(|| stored.request_id.map(|id| id.to_string())),
            value: self.value.unwrap_or_else(|| stored.value.clone()),
            unit: self.unit.unwrap_or_else(|| stored.unit.clone()),
            normal_range: self
                .normal_range
                .unwrap_or_else(|| stored.normal_range.clone()),
        }
    }
}

impl Entry {
    pub fn differs(&self, new: &New) -> Vec<&'static str> {
        let request = self.request_id.map(|id| id.to_string());
        [
            ("name", self.name != new.name),
            ("on_date", self.on_date != new.on_date),
            ("status", Some(&self.status) != new.status.as_ref()),
            ("notes", self.notes != new.notes),
            ("severity", self.severity != new.severity),
            ("request_id", request != new.request_id),
            ("value", self.value != new.value),
            ("unit", self.unit != new.unit),
            ("normal_range", self.normal_range != new.normal_range),
        ]
        .into_iter()
        .filter_map(|(field, changed)| changed.then_some(field))
        .collect()
    }
}

impl New {
    pub fn link(&self) -> Option<Uuid> {
        self.request_id.as_ref().and_then(|text| text.parse().ok())
    }

    pub fn check(&self, kind: &str, before: Option<&str>) -> Problems {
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
            STATUSES.contains(&status)
                && (kind != "test_request"
                    || status == before.unwrap_or("active")
                    || (before.is_some() && status == "entered_in_error")),
        );
        need("notes", within(&self.notes, 1000));
        need("value", !result || self.value.is_some());
        need(
            "severity",
            self.severity
                .as_deref()
                .is_none_or(|word| kind == "condition" && SEVERITIES.contains(&word)),
        );
        need("dose", self.dose.is_none());
        need("request_id", self.link().is_none() || result);
        need(
            "request_id",
            self.request_id.is_none() || self.link().is_some(),
        );
        for (field, text, max) in [
            ("value", &self.value, 100),
            ("unit", &self.unit, 20),
            ("normal_range", &self.normal_range, 50),
        ] {
            need(field, within(text, max) && (result || text.is_none()));
        }
        bad
    }
}
