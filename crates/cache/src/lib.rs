use serde::{Serialize, de::DeserializeOwned};
use uuid::Uuid;

pub enum Key {
    Departments(Uuid),
    Dashboard(Uuid),
}

#[derive(Clone)]
pub struct Cache {}

impl Cache {
    pub async fn connect(_redis_url: Option<&str>) -> Cache {
        Cache {}
    }

    pub async fn get_or<T, F>(&self, _key: Key, load: F) -> anyhow::Result<T>
    where
        T: Serialize + DeserializeOwned,
        F: Future<Output = anyhow::Result<T>>,
    {
        load.await
    }

    pub async fn forget(&self, _key: Key) {}

    pub async fn allow(&self, _who: &str, _per_minute: u32) -> bool {
        false
    }
}
