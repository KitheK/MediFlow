use std::{collections::HashMap, sync::LazyLock};

use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use uuid::Uuid;

use crate::{Actor, Role, Service};

include!(concat!(env!("OUT_DIR"), "/contracts.rs"));

#[derive(Debug)]
pub struct Denied;

impl IntoResponse for Denied {
    fn into_response(self) -> Response {
        StatusCode::FORBIDDEN.into_response()
    }
}

#[derive(Deserialize)]
struct Contract {
    paths: HashMap<String, HashMap<String, serde_json::Value>>,
}

#[derive(Deserialize)]
struct Callers {
    #[serde(default)]
    roles: Vec<Role>,
    #[serde(default)]
    services: Vec<String>,
}

#[derive(Default)]
struct Rule {
    roles: Vec<Role>,
    services: Vec<String>,
}

static RULES: LazyLock<HashMap<String, Rule>> = LazyLock::new(|| rules_from(CONTRACTS));

fn rules_from(documents: &[&str]) -> HashMap<String, Rule> {
    let mut rules = HashMap::new();
    for text in documents {
        let contract: Contract = serde_saphyr::from_str(text).expect("a contract is readable");
        for operation in contract.paths.into_values().flat_map(HashMap::into_values) {
            let (Some(id), Some(callers)) = (
                operation.get("operationId").and_then(|id| id.as_str()),
                operation.get("x-callers"),
            ) else {
                continue;
            };
            let callers: Callers =
                serde_json::from_value(callers.clone()).expect("callers are roles or services");
            rules.insert(
                id.to_string(),
                Rule {
                    roles: callers.roles,
                    services: callers.services,
                },
            );
        }
    }
    rules
}

pub fn allow(actor: &Actor, operation: &'static str, hospital: Option<Uuid>) -> Result<(), Denied> {
    let rule = RULES.get(operation).ok_or(Denied)?;
    if !rule.roles.contains(&actor.role) {
        return Err(Denied);
    }
    match actor.emergency_reason.as_deref() {
        Some(reason) if reason.trim().is_empty() => Err(Denied),
        Some(_) => {
            tracing::warn!(person = %actor.person, operation, "emergency access");
            Ok(())
        }
        None if actor.role == Role::Admin => Ok(()),
        None => match (actor.hospital, hospital) {
            (_, None) => Ok(()),
            (Some(own), Some(asked)) if own == asked => Ok(()),
            _ => Err(Denied),
        },
    }
}

pub fn allow_service(service: &Service, operation: &'static str) -> Result<(), Denied> {
    match RULES.get(operation) {
        Some(rule) if rule.services.contains(&service.name) => Ok(()),
        _ => Err(Denied),
    }
}
