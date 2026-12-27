use std::{env, net::SocketAddr};

use anyhow::{Context, bail};
use base64::{Engine, engine::general_purpose::STANDARD};
use ed25519_dalek::VerifyingKey;

const REGIONS: [&str; 3] = ["north", "south", "national"];

pub struct Settings {
    pub listen: SocketAddr,
    pub region: &'static str,
    pub database_url: String,
    pub redis_url: Option<String>,
    pub pass_key: VerifyingKey,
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
        })
    }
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

    fn read(changed: &str, value: Option<&str>) -> anyhow::Result<Settings> {
        Settings::read(|name| {
            if name == changed {
                return value.map(String::from);
            }
            match name {
                "REGION" => Some("north".into()),
                "DATABASE_URL" => Some("postgres://localhost/mediflow".into()),
                "PASS_PUBLIC_KEY" => Some(KEY.into()),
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
    }

    #[test]
    fn a_missing_setting_is_named() {
        for name in ["REGION", "DATABASE_URL", "PASS_PUBLIC_KEY"] {
            let error = read(name, None).err().unwrap();
            assert!(error.to_string().contains(name));
        }
    }

    #[test]
    fn a_wrong_setting_is_refused_without_repeating_it() {
        for name in ["REGION", "LISTEN", "PASS_PUBLIC_KEY"] {
            let error = read(name, Some("nonsense")).err().unwrap();
            let message = format!("{error:#}");
            assert!(message.contains(name) && !message.contains("nonsense"));
        }
    }
}
