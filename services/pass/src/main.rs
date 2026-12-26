use platform::{App, Settings};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    platform::start_logs("pass")?;
    let settings = Settings::from_env()?;
    let app = App::connect(&settings).await?;
    pass::MIGRATOR.run(&app.db).await?;
    platform::serve(settings.listen, pass::router(app)).await
}
