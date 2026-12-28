use std::{future::Future, net::SocketAddr};

use anyhow::Context;
use axum::{Router, extract::MatchedPath, http::Request};
use tokio::{net::TcpListener, signal};
use tower_http::trace::{DefaultOnResponse, TraceLayer};
use tracing::Level;

use crate::{
    health,
    limits::{Limits, limit},
    settings::limits_from_env,
    traces::REQUEST_TARGET,
};

pub async fn serve(listen: SocketAddr, router: Router) -> anyhow::Result<()> {
    serve_with(listen, router, limits_from_env()?).await
}

pub async fn serve_with(listen: SocketAddr, router: Router, limits: Limits) -> anyhow::Result<()> {
    let listener = TcpListener::bind(listen)
        .await
        .with_context(|| format!("could not listen on {listen}"))?;
    tracing::info!(%listen, "listening");
    serve_until(listener, router, limits, asked_to_stop()).await
}

pub async fn serve_until(
    listener: TcpListener,
    router: Router,
    limits: Limits,
    stop: impl Future<Output = ()> + Send + 'static,
) -> anyhow::Result<()> {
    let app = limit(router.merge(health::live()), limits).layer(
        TraceLayer::new_for_http()
            .make_span_with(|request: &Request<_>| {
                let path = request
                    .extensions()
                    .get::<MatchedPath>()
                    .map_or("no such address", MatchedPath::as_str);
                tracing::info_span!(target: REQUEST_TARGET, "request", method = %request.method(), path)
            })
            .on_response(DefaultOnResponse::new().level(Level::INFO)),
    );
    axum::serve(listener, app)
        .with_graceful_shutdown(stop)
        .await?;
    tracing::info!("stopped");
    Ok(())
}

#[cfg(unix)]
async fn asked_to_stop() {
    let mut terminate = signal::unix::signal(signal::unix::SignalKind::terminate())
        .expect("the system lets a program listen for a stop signal");
    tokio::select! {
        _ = signal::ctrl_c() => {}
        _ = terminate.recv() => {}
    }
}

#[cfg(not(unix))]
async fn asked_to_stop() {
    let _ = signal::ctrl_c().await;
}
