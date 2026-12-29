use std::{
    collections::HashMap,
    time::{Duration, Instant},
};

use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode, decode_header, jwk::Jwk};
use platform::SignIn;
use serde::Deserialize;
use serde_json::Value;
use tokio::sync::Mutex;
use uuid::Uuid;

use crate::{Actor, Role, Service};

const AUDIENCE: &str = "mediflow";
const WEB: &str = "mediflow-web";
const SERVICES: [(&str, &str); 4] = [
    ("mediflow-core", "core"),
    ("mediflow-mpi", "mpi"),
    ("mediflow-pass", "pass"),
    ("mediflow-worker", "worker"),
];
const ALGORITHMS: [Algorithm; 2] = [Algorithm::RS256, Algorithm::EdDSA];
const LEEWAY_SECONDS: u64 = 30;
const REFRESH_AFTER: Duration = Duration::from_secs(300);
const RETRY_AFTER: Duration = Duration::from_secs(10);
const FETCH_TIMEOUT: Duration = Duration::from_secs(2);

pub enum Identity {
    Person(Actor),
    Service(Service),
}

#[derive(Clone)]
pub struct NoKeys;

#[derive(Deserialize)]
struct Claims {
    sub: Uuid,
    azp: String,
    #[serde(default)]
    hospital_id: Option<Uuid>,
    #[serde(default)]
    realm_access: RealmAccess,
}

#[derive(Default, Deserialize)]
struct RealmAccess {
    roles: Vec<String>,
}

#[derive(Deserialize)]
struct Published {
    keys: Vec<Value>,
}

#[derive(Default)]
struct Held {
    keys: Option<HashMap<String, DecodingKey>>,
    asked: Option<Instant>,
}

pub struct Tokens {
    sign_in: Option<SignIn>,
    http: reqwest::Client,
    held: Mutex<Held>,
}

impl Tokens {
    pub fn new(sign_in: Option<SignIn>) -> Tokens {
        if sign_in.is_none() {
            tracing::warn!("nobody can sign in, SIGN_IN_URL is missing or wrong");
        }
        Tokens {
            sign_in,
            http: reqwest::Client::new(),
            held: Mutex::default(),
        }
    }

    pub async fn read(&self, token: &str) -> Result<Option<Identity>, NoKeys> {
        let (Some(sign_in), Ok(header)) = (&self.sign_in, decode_header(token)) else {
            return Ok(None);
        };
        let Some(id) = header.kid.filter(|_| ALGORITHMS.contains(&header.alg)) else {
            return Ok(None);
        };
        let Some(key) = self.key(sign_in, &id).await? else {
            return Ok(None);
        };
        let mut rules = Validation::new(header.alg);
        rules.leeway = LEEWAY_SECONDS;
        rules.validate_nbf = true;
        rules.set_audience(&[AUDIENCE]);
        rules.set_issuer(&[&sign_in.issuer]);
        rules.set_required_spec_claims(&["exp", "iss", "aud", "sub"]);
        let claims = decode::<Claims>(token, &key, &rules);
        Ok(claims.ok().and_then(|token| identity(token.claims)))
    }

    async fn key(&self, sign_in: &SignIn, id: &str) -> Result<Option<DecodingKey>, NoKeys> {
        let mut held = self.held.lock().await;
        let known = held.keys.as_ref().is_some_and(|keys| keys.contains_key(id));
        let wait = if known { REFRESH_AFTER } else { RETRY_AFTER };
        if held.asked.is_none_or(|asked| asked.elapsed() >= wait) {
            held.asked = Some(Instant::now());
            match self.fetch(&sign_in.keys_url).await {
                Ok(keys) => held.keys = Some(keys),
                Err(error) => tracing::warn!(%error, "the sign-in keys could not be read"),
            }
        }
        let keys = held.keys.as_ref().ok_or(NoKeys)?;
        Ok(keys.get(id).cloned())
    }

    async fn fetch(&self, address: &str) -> reqwest::Result<HashMap<String, DecodingKey>> {
        let request = self.http.get(address).timeout(FETCH_TIMEOUT);
        let answer = request.send().await?.error_for_status()?;
        let published: Published = answer.json().await?;
        Ok(published.keys.into_iter().filter_map(signing_key).collect())
    }
}

fn signing_key(published: Value) -> Option<(String, DecodingKey)> {
    if published["use"] != "sig" {
        return None;
    }
    let key: Jwk = serde_json::from_value(published).ok()?;
    let decoding = DecodingKey::from_jwk(&key).ok()?;
    Some((key.common.key_id?, decoding))
}

fn identity(claims: Claims) -> Option<Identity> {
    if let Some((_, name)) = SERVICES.iter().find(|(client, _)| *client == claims.azp) {
        let name = (*name).to_owned();
        return Some(Identity::Service(Service { name }));
    }
    let named = claims.realm_access.roles.into_iter();
    let roles: Vec<Role> = named
        .filter_map(|name| serde_json::from_value(Value::String(name)).ok())
        .collect();
    match roles[..] {
        [role] if claims.azp == WEB => Some(Identity::Person(Actor {
            person: claims.sub,
            role,
            hospital: claims.hospital_id,
            emergency_reason: None,
        })),
        _ => None,
    }
}
