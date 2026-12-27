use platform::{App, Event};

pub async fn on_event(_app: &App, _event: &Event) -> anyhow::Result<()> {
    anyhow::bail!("decisions does not handle events yet")
}
