use platform::{App, Settings};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    platform::start_logs("mpi")?;
    let settings = Settings::from_env()?;
    let app = App::connect(&settings).await?;
    platform::MIGRATOR.run(&app.db).await?;
    audit::MIGRATOR.run(&app.db).await?;
    mpi::MIGRATOR.run(&app.db).await?;
    platform::serve(settings.listen, mpi::router(app)).await
}
