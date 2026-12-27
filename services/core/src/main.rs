use platform::{App, Settings};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    platform::start_logs("core")?;
    let settings = Settings::from_env()?;
    let app = App::connect(&settings).await?;
    core_service::migrate(&app.db).await?;
    platform::serve(settings.listen, core_service::router(app)).await
}
