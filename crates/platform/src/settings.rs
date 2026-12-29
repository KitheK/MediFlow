use std::{env, net::SocketAddr, str::FromStr, time::Duration};

use anyhow::{Context, bail};
use base64::{Engine, engine::general_purpose::STANDARD};
use ed25519_dalek::VerifyingKey;

use crate::Limits;

const REGIONS: [&str; 3] = ["north", "south", "national"];

pub struct Settings {
    pub listen: SocketAddr,
    pub region: &'static str,
    pub database_url: String,
    pub redis_url: Option<String>,
    pub pass_key: VerifyingKey,
    pub db_connections: u32,
    pub limits: Limits,
    pub sign_in: SignIn,
}

#[derive(Clone)]
pub struct SignIn {
    pub issuer: String,
    pub keys_url: String,
}

impl Settings {
    pub fn from_env() -> anyhow::Result<Settings> {
        Settings::read(from_env)
    }

    fn read(get: impl Fn(&str) -> Option<String>) -> anyhow::Result<Settings> {
        let needed = |name| get(name).with_context(|| format!("{name} is not set"));
        Ok(Settings {
            listen: address(get("LISTEN"))?,
            region: region(&needed("REGION")?)?,
            database_url: needed("DATABASE_URL")?,
            redis_url: get("REDIS_URL"),
            pass_key: public_key(&needed("PASS_PUBLIC_KEY")?)
                .context("PASS_PUBLIC_KEY is not a base64 Ed25519 public key")?,
            db_connections: number(get("DB_CONNECTIONS"), "DB_CONNECTIONS", 10)?,
            limits: read_limits(&get)?,
            sign_in: read_sign_in(&get)?,
        })
    }
}

fn read_limits(get: &impl Fn(&str) -> Option<String>) -> anyhow::Result<Limits> {
    let defaults = Limits::default();
    Ok(Limits {
        max_body_bytes: number(
            get("MAX_BODY_BYTES"),
            "MAX_BODY_BYTES",
            defaults.max_body_bytes,
        )?,
        request_timeout: Duration::from_secs(number(
            get("REQUEST_TIMEOUT_SECONDS"),
            "REQUEST_TIMEOUT_SECONDS",
            defaults.request_timeout.as_secs(),
        )?),
    })
}

fn read_sign_in(get: &impl Fn(&str) -> Option<String>) -> anyhow::Result<SignIn> {
    let issuer = get("SIGN_IN_URL").context("SIGN_IN_URL is not set")?;
    let safe = ["https://", "http://localhost:", "http://127.0.0.1:"];
    if !starts_with_one(&issuer, &safe) {
        bail!("SIGN_IN_URL is not an https address");
    }
    let keys_url = get("SIGN_IN_KEYS_URL")
        .unwrap_or_else(|| format!("{issuer}/protocol/openid-connect/certs"));
    if !starts_with_one(&keys_url, &["https://", "http://"]) {
        bail!("SIGN_IN_KEYS_URL is not a web address");
    }
    Ok(SignIn { issuer, keys_url })
}

fn starts_with_one(address: &str, starts: &[&str]) -> bool {
    starts
        .iter()
        .any(|start| address.strip_prefix(start).is_some_and(|rest| !rest.is_empty()))
}

pub fn sign_in_from_env() -> anyhow::Result<SignIn> {
    read_sign_in(&from_env)
}

pub fn limits_from_env() -> anyhow::Result<Limits> {
    read_limits(&from_env)
}

pub fn listen_address() -> anyhow::Result<SocketAddr> {
    address(from_env("LISTEN"))
}

fn from_env(name: &str) -> Option<String> {
    env::var(name).ok().filter(|value| !value.is_empty())
}

fn address(value: Option<String>) -> anyhow::Result<SocketAddr> {
    value
        .as_deref()
        .unwrap_or("0.0.0.0:8080")
        .parse()
        .context("LISTEN is not an address and port")
}

fn number<T: FromStr + PartialOrd + Default>(
    value: Option<String>,
    name: &str,
    default: T,
) -> anyhow::Result<T> {
    match value {
        None => Ok(default),
        Some(text) => match text.parse::<T>() {
            Ok(number) if number > T::default() => Ok(number),
            _ => bail!("{name} is not a positive whole number"),
        },
    }
}

fn region(value: &str) -> anyhow::Result<&'static str> {
    match REGIONS.into_iter().find(|region| *region == value) {
        Some(region) => Ok(region),
        None => bail!("REGION must be one of {}", REGIONS.join(", ")),
    }
}

fn public_key(value: &str) -> Option<VerifyingKey> {
    let bytes = STANDARD.decode(value).ok()?;
    VerifyingKey::from_bytes(bytes.as_slice().try_into().ok()?).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: &str = "11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo=";
    const SIGN_IN: &str = "https://sign-in.test/realms/mediflow";

    fn read(changed: &str, value: Option<&str>) -> anyhow::Result<Settings> {
        Settings::read(|name| {
            if name == changed {
                return value.map(String::from);
            }
            match name {
                "REGION" => Some("north".into()),
                "DATABASE_URL" => Some("postgres://localhost/mediflow".into()),
                "PASS_PUBLIC_KEY" => Some(KEY.into()),
                "SIGN_IN_URL" => Some(SIGN_IN.into()),
                _ => None,
            }
        })
    }

    #[test]
    fn the_listed_settings_are_enough() {
        let settings = read("", None).unwrap();
        assert_eq!(settings.region, "north");
        assert_eq!(settings.listen.port(), 8080);
        assert!(settings.redis_url.is_none());
        assert_eq!(settings.limits, Limits::default());
        assert_eq!(settings.db_connections, 10);
    }

    #[test]
    fn the_keys_are_beside_the_sign_in_address_unless_set() {
        let keys_url = |value| read("SIGN_IN_KEYS_URL", value).unwrap().sign_in.keys_url;
        assert_eq!(
            keys_url(None),
            format!("{SIGN_IN}/protocol/openid-connect/certs")
        );
        assert_eq!(
            keys_url(Some("http://keycloak:8080/certs")),
            "http://keycloak:8080/certs"
        );
    }

    #[test]
    fn a_sign_in_address_must_be_safe() {
        for address in ["http://sign-in.test/realms/mediflow", "https://"] {
            assert!(read("SIGN_IN_URL", Some(address)).is_err());
        }
        let local = "http://localhost:18080/realms/mediflow";
        assert_eq!(
            read("SIGN_IN_URL", Some(local)).unwrap().sign_in.issuer,
            local
        );
    }

    #[test]
    fn limits_can_be_changed_but_not_to_nothing() {
        let settings = read("MAX_BODY_BYTES", Some("2048")).unwrap();
        assert_eq!(settings.limits.max_body_bytes, 2048);
        for name in [
            "MAX_BODY_BYTES",
            "REQUEST_TIMEOUT_SECONDS",
            "DB_CONNECTIONS",
        ] {
            for value in ["0", "-1", "lots"] {
                assert!(read(name, Some(value)).is_err());
            }
        }
    }

    #[test]
    fn serve_reads_the_same_limits_as_settings() {
        let get = |name: &str| match name {
            "MAX_BODY_BYTES" => Some("2048".to_string()),
            "REQUEST_TIMEOUT_SECONDS" => Some("5".to_string()),
            _ => None,
        };
        let limits = read_limits(&get).unwrap();
        assert_eq!(limits.max_body_bytes, 2048);
        assert_eq!(limits.request_timeout, Duration::from_secs(5));
        assert_eq!(read_limits(&|_: &str| None).unwrap(), Limits::default());
        assert!(read_limits(&|_: &str| Some("0".to_string())).is_err());
    }

    #[test]
    fn a_missing_setting_is_named() {
        for name in ["REGION", "DATABASE_URL", "PASS_PUBLIC_KEY", "SIGN_IN_URL"] {
            let error = read(name, None).err().unwrap();
            assert!(error.to_string().contains(name));
        }
    }

    #[test]
    fn a_wrong_setting_is_refused_without_repeating_it() {
        for name in [
            "REGION",
            "LISTEN",
            "PASS_PUBLIC_KEY",
            "SIGN_IN_URL",
            "SIGN_IN_KEYS_URL",
        ] {
            let error = read(name, Some("nonsense")).err().unwrap();
            let message = format!("{error:#}");
            assert!(message.contains(name) && !message.contains("nonsense"));
        }
    }
}
