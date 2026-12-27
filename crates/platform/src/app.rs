use anyhow::Context;
use cache::Cache;
use ed25519_dalek::VerifyingKey;
use sqlx::PgPool;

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
            db: PgPool::connect(&settings.database_url)
                .await
                .context("the database did not answer")?,
            region: settings.region,
            cache: Cache::connect(settings.redis_url.as_deref()).await,
            pass_key: settings.pass_key,
        })
    }
}
