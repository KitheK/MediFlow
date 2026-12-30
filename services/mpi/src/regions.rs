use std::{collections::HashMap, env, time::Duration};

use chrono::NaiveDate;
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

#[derive(Debug, Deserialize)]
pub struct Fields {
    pub id: Uuid,
    pub version: i32,
    pub first_name: String,
    pub last_name: String,
    pub birth_date: NaiveDate,
    pub address: Option<String>,
}

#[derive(Deserialize)]
struct Answer {
    patients: Vec<Fields>,
}

#[derive(Clone)]
pub struct Regions {
    urls: HashMap<String, String>,
    client: reqwest::Client,
}

#[derive(Debug, thiserror::Error)]
#[error("a region did not answer")]
pub struct Unreachable;

impl Regions {
    pub fn new(urls: HashMap<String, String>) -> Regions {
        let client = reqwest::Client::new();
        Regions { urls, client }
    }

    pub fn from_env() -> Regions {
        let text = env::var("REGION_URLS").unwrap_or_default();
        let urls = text
            .split(',')
            .filter_map(|pair| pair.split_once('='))
            .map(|(r, u)| (r.trim().into(), u.trim().trim_end_matches('/').into()))
            .collect();
        Regions::new(urls)
    }

    pub async fn fetch(&self, region: &str, patient: Uuid) -> Result<Option<Fields>, Unreachable> {
        let url = self.urls.get(region).ok_or(Unreachable)?;
        let sent = self
            .client
            .post(format!("{url}/internal/patients/matching-fields"))
            .timeout(Duration::from_secs(5))
            .header("x-service-name", "mpi")
            .json(&json!({ "patient_ids": [patient] }))
            .send();
        let answer: Answer = async { sent.await?.error_for_status()?.json().await }
            .await
            .map_err(|_: reqwest::Error| Unreachable)?;
        Ok(answer
            .patients
            .into_iter()
            .find(|found| found.id == patient))
    }
}
