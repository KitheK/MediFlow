use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use redis::aio::{ConnectionManager, ConnectionManagerConfig};
use redis::{Client, Script};
use serde::{Serialize, de::DeserializeOwned};
use tokio::sync::Mutex as AsyncMutex;
use uuid::Uuid;

const DEPARTMENTS_SECONDS: u64 = 600;
const DASHBOARD_SECONDS: u64 = 30;
const WINDOW: Duration = Duration::from_secs(60);
const REDIS_PATIENCE: Duration = Duration::from_millis(100);
const REDIS_PAUSE: Duration = Duration::from_secs(2);
const DELETE_AGAIN_AFTER: Duration = Duration::from_millis(500);

const COUNT_REQUEST: &str = "local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return n";

const KEEP_IF_UNCHANGED: &str = "if (redis.call('GET', KEYS[2]) or '') == ARGV[1] then
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3]) end";

pub enum Key {
    Departments(Uuid),
    Dashboard(Uuid),
}

impl Key {
    fn name(&self) -> String {
        match self {
            Key::Departments(hospital) => format!("cache:departments:{hospital}"),
            Key::Dashboard(hospital) => format!("cache:dashboard:{hospital}"),
        }
    }

    fn seconds(&self) -> u64 {
        match self {
            Key::Departments(_) => DEPARTMENTS_SECONDS,
            Key::Dashboard(_) => DASHBOARD_SECONDS,
        }
    }
}

fn last_change(name: &str) -> String {
    format!("{name}:changed")
}

struct Link {
    client: Client,
    connection: AsyncMutex<Option<ConnectionManager>>,
    paused_until: Mutex<Option<Instant>>,
    owed_deletes: Mutex<OwedDeletes>,
}

#[derive(Default)]
struct OwedDeletes {
    names: HashSet<String>,
    is_retrying: bool,
}

#[derive(Clone)]
pub struct Cache {
    link: Option<Arc<Link>>,
    own_counts: Arc<Mutex<HashMap<String, (Instant, u32)>>>,
}

impl Cache {
    pub async fn connect(redis_url: Option<&str>) -> Cache {
        let link = redis_url.and_then(|url| match Client::open(url) {
            Ok(client) => Some(Arc::new(Link {
                client,
                connection: AsyncMutex::new(None),
                paused_until: Mutex::new(None),
                owed_deletes: Mutex::default(),
            })),
            Err(_) => {
                tracing::warn!("REDIS_URL is not usable, the cache works without Redis");
                None
            }
        });
        let cache = Cache {
            link,
            own_counts: Arc::default(),
        };
        let _: Option<String> = cache
            .ask(false, async |mut c| {
                redis::cmd("PING").query_async(&mut c).await
            })
            .await;
        cache
    }

    async fn connection(&self, link: &Link, force: bool) -> Option<ConnectionManager> {
        if !force && link.is_paused() {
            return None;
        }
        let mut slot = link.connection.lock().await;
        if let Some(connection) = slot.as_ref() {
            return Some(connection.clone());
        }
        if !force && link.is_paused() {
            return None;
        }
        let config = ConnectionManagerConfig::new()
            .set_number_of_retries(0)
            .set_connection_timeout(Some(REDIS_PATIENCE))
            .set_response_timeout(Some(REDIS_PATIENCE));
        match ConnectionManager::new_with_config(link.client.clone(), config).await {
            Ok(connection) => {
                *slot = Some(connection.clone());
                Some(connection)
            }
            Err(_) => None,
        }
    }

    async fn ask<T>(
        &self,
        force: bool,
        run: impl AsyncFnOnce(ConnectionManager) -> redis::RedisResult<T>,
    ) -> Option<T> {
        let link = self.link.as_ref()?;
        let attempt = tokio::time::timeout(REDIS_PATIENCE, async {
            let connection = self.connection(link, force).await?;
            run(connection).await.ok()
        })
        .await;
        match attempt {
            Ok(Some(answer)) => Some(answer),
            Ok(None) if !force && link.is_paused() => None,
            _ => {
                link.pause();
                None
            }
        }
    }

    async fn delete(&self, name: &str) -> bool {
        let Some(link) = self.link.as_ref() else {
            return true;
        };
        if self.try_delete(link, name).await {
            return true;
        }
        let mut owed = link.owed_deletes.lock().unwrap_or_else(|e| e.into_inner());
        owed.names.insert(name.to_owned());
        if !owed.is_retrying {
            owed.is_retrying = true;
            tokio::spawn(self.clone().delete_until_done(link.clone()));
        }
        false
    }

    async fn try_delete(&self, link: &Link, name: &str) -> bool {
        let deleted: Option<(i64,)> = self
            .ask(true, async |mut c| {
                redis::pipe()
                    .atomic()
                    .cmd("SET")
                    .arg(last_change(name))
                    .arg(Uuid::now_v7().to_string())
                    .ignore()
                    .cmd("DEL")
                    .arg(name)
                    .query_async(&mut c)
                    .await
            })
            .await;
        if deleted.is_some() {
            let mut owed = link.owed_deletes.lock().unwrap_or_else(|e| e.into_inner());
            owed.names.remove(name);
        }
        deleted.is_some()
    }

    async fn delete_until_done(self, link: Arc<Link>) {
        loop {
            tokio::time::sleep(DELETE_AGAIN_AFTER).await;
            loop {
                let Some(name) = link.next_owed_delete() else {
                    return;
                };
                if !self.try_delete(&link, &name).await {
                    break;
                }
            }
        }
    }

    pub async fn get_or<T, F>(&self, key: Key, load: F) -> anyhow::Result<T>
    where
        T: Serialize + DeserializeOwned,
        F: Future<Output = anyhow::Result<T>>,
    {
        let name = key.name();
        if self.owes_delete(&name) && !self.delete(&name).await {
            return load.await;
        }
        let kept: Option<(Option<String>, Option<String>)> = self
            .ask(false, async |mut c| {
                redis::cmd("MGET")
                    .arg(&name)
                    .arg(last_change(&name))
                    .query_async(&mut c)
                    .await
            })
            .await;
        if let Some((Some(text), _)) = &kept
            && let Ok(value) = serde_json::from_str(text)
        {
            return Ok(value);
        }
        let value = load.await?;
        if let Some((_, change)) = kept
            && let Ok(text) = serde_json::to_string(&value)
        {
            let seconds = key.seconds();
            let _: Option<()> = self
                .ask(false, async |mut c| {
                    Script::new(KEEP_IF_UNCHANGED)
                        .key(&name)
                        .key(last_change(&name))
                        .arg(change.unwrap_or_default())
                        .arg(text)
                        .arg(seconds)
                        .invoke_async(&mut c)
                        .await
                })
                .await;
        }
        Ok(value)
    }

    pub async fn forget(&self, key: Key) {
        self.delete(&key.name()).await;
    }

    fn owes_delete(&self, name: &str) -> bool {
        self.link.as_ref().is_some_and(|link| {
            let owed = link.owed_deletes.lock().unwrap_or_else(|e| e.into_inner());
            owed.names.contains(name)
        })
    }

    pub async fn allow(&self, who: &str, per_minute: u32) -> bool {
        let name = format!("cache:limit:{who}");
        let counted: Option<i64> = self
            .ask(false, async |mut c| {
                Script::new(COUNT_REQUEST)
                    .key(&name)
                    .arg(WINDOW.as_millis() as u64)
                    .invoke_async(&mut c)
                    .await
            })
            .await;
        match counted {
            Some(count) => count <= i64::from(per_minute),
            None => self.allow_alone(&name, per_minute),
        }
    }

    fn allow_alone(&self, name: &str, per_minute: u32) -> bool {
        let now = Instant::now();
        let mut counts = self.own_counts.lock().unwrap_or_else(|e| e.into_inner());
        counts.retain(|_, (started, _)| now.duration_since(*started) < WINDOW);
        let entry = counts.entry(name.to_owned()).or_insert((now, 0));
        entry.1 = entry.1.saturating_add(1);
        entry.1 <= per_minute
    }
}

impl Link {
    fn next_owed_delete(&self) -> Option<String> {
        let mut owed = self.owed_deletes.lock().unwrap_or_else(|e| e.into_inner());
        let next = owed.names.iter().next().cloned();
        owed.is_retrying = next.is_some();
        next
    }

    fn is_paused(&self) -> bool {
        let paused = self.paused_until.lock().unwrap_or_else(|e| e.into_inner());
        paused.is_some_and(|until| Instant::now() < until)
    }

    fn pause(&self) {
        let mut paused = self.paused_until.lock().unwrap_or_else(|e| e.into_inner());
        *paused = Some(Instant::now() + REDIS_PAUSE);
    }
}
