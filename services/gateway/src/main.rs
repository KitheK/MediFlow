#[tokio::main]
async fn main() -> anyhow::Result<()> {
    platform::start_logs("gateway")?;
    platform::serve(platform::listen_address()?, gateway::router()).await
}
