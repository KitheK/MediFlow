use std::time::Duration;

use anyhow::Context;
use core_service::Module;
use platform::{App, Event};

const LOCK: i64 = 7301;

pub struct National {
    client: reqwest::Client,
    url: String,
}

impl National {
    pub fn new(url: &str) -> anyhow::Result<National> {
        Ok(National {
            client: reqwest::Client::builder()
                .timeout(Duration::from_secs(10))
                .build()?,
            url: format!("{}/internal/events", url.trim_end_matches('/')),
        })
    }

    async fn send(&self, region: &str, event: &Event) -> anyhow::Result<()> {
        self.client
            .post(&self.url)
            .header("x-service-name", "worker")
            .json(&Envelope { region, event })
            .send()
            .await
            .context("the national service did not answer")?
            .error_for_status()
            .context("the national service refused the event")?;
        Ok(())
    }
}

#[derive(serde::Serialize)]
struct Envelope<'a> {
    region: &'a str,
    #[serde(flatten)]
    event: &'a Event,
}

struct Waiting {
    position: i64,
    transaction: i64,
    event: Event,
}

async fn deliver_once(
    app: &App,
    event: &Event,
    target: &str,
    send: impl Future<Output = anyhow::Result<()>>,
) -> anyhow::Result<()> {
    let done: bool = sqlx::query_scalar(
        "select exists (select 1 from worker.deliveries where event_id = $1 and target = $2)",
    )
    .bind(event.id)
    .bind(target)
    .fetch_one(&app.db)
    .await?;
    if done {
        return Ok(());
    }
    send.await
        .with_context(|| format!("{target} did not take the event"))?;
    sqlx::query(
        "insert into worker.deliveries (event_id, target) values ($1, $2) on conflict do nothing",
    )
    .bind(event.id)
    .bind(target)
    .execute(&app.db)
    .await?;
    Ok(())
}

pub async fn pump(
    app: &App,
    modules: &[Module],
    national: Option<&National>,
    batch: i64,
) -> anyhow::Result<usize> {
    let mut tx = app.db.begin().await?;
    let locked: bool = sqlx::query_scalar("select pg_try_advisory_xact_lock($1)")
        .bind(LOCK)
        .fetch_one(&mut *tx)
        .await?;
    if !locked {
        return Ok(0);
    }
    let waiting = sqlx::query_as::<
        _,
        (
            i64,
            i64,
            uuid::Uuid,
            String,
            uuid::Uuid,
            chrono::DateTime<chrono::Utc>,
            serde_json::Value,
        ),
    >(
        "select e.position, e.transaction::text::bigint, e.id, e.kind, e.subject, e.at, e.data \
         from platform.events e, worker.cursor c \
         where (e.transaction, e.position) > (c.transaction::text::xid8, c.position) \
         and e.transaction < pg_snapshot_xmin(pg_current_snapshot()) \
         order by e.transaction, e.position limit $1",
    )
    .bind(batch)
    .fetch_all(&mut *tx)
    .await?
    .into_iter()
    .map(
        |(position, transaction, id, kind, subject, at, data)| Waiting {
            position,
            transaction,
            event: Event {
                id,
                kind,
                subject,
                at,
                data,
            },
        },
    );
    let mut delivered = 0;
    let mut failure = None;
    for waiting in waiting {
        match hand_over(app, modules, national, &waiting).await {
            Ok(()) => {
                sqlx::query("delete from worker.deliveries where event_id = $1")
                    .bind(waiting.event.id)
                    .execute(&mut *tx)
                    .await?;
                sqlx::query("update worker.cursor set transaction = $1, position = $2")
                    .bind(waiting.transaction)
                    .bind(waiting.position)
                    .execute(&mut *tx)
                    .await?;
                delivered += 1;
            }
            Err(error) => {
                failure = Some(error);
                break;
            }
        }
    }
    tx.commit().await?;
    match failure {
        Some(error) => Err(error),
        None => Ok(delivered),
    }
}

async fn hand_over(
    app: &App,
    modules: &[Module],
    national: Option<&National>,
    waiting: &Waiting,
) -> anyhow::Result<()> {
    for module in modules {
        deliver_once(
            app,
            &waiting.event,
            module.name,
            (module.on_event)(app, &waiting.event),
        )
        .await?;
    }
    if let Some(national) = national {
        deliver_once(
            app,
            &waiting.event,
            "national",
            national.send(app.region, &waiting.event),
        )
        .await?;
    }
    Ok(())
}
