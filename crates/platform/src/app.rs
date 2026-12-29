use std::time::Duration;

use anyhow::Context;
use cache::Cache;
use ed25519_dalek::VerifyingKey;
use sqlx::{PgPool, postgres::PgPoolOptions};

use crate::Settings;

#[derive(Clone)]
pub struct App {
    pub db: PgPool,
    pub region: &'static str,
    pub cache: Cache,
    pub pass_key: VerifyingKey,
}

impl App {
    pub async fn connect(settings: &Settings) -> anyhow::Result<App> {
        Ok(App {
            db: PgPoolOptions::new()
                .max_connections(settings.db_connections)
                .acquire_timeout(Duration::from_secs(5))
                .connect(&settings.database_url)
                .await
                .context("the database did not answer")?,
            region: settings.region,
            cache: Cache::connect(settings.redis_url.as_deref()).await,
            pass_key: settings.pass_key,
        })
    }
}
