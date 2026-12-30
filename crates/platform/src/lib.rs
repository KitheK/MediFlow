mod app;
mod errors;
mod events;
mod health;
mod limits;
mod logs;
mod server;
mod settings;
#[cfg(feature = "testing")]
pub mod testing;
mod traces;

use sqlx::migrate::Migrator;

pub use app::App;
pub use errors::ApiError;
pub use events::{Event, publish};
pub use health::ready;
pub use limits::Limits;
pub use logs::{start_logs, subscriber, subscriber_with_traces};
pub use server::{serve, serve_until, serve_with};
pub use settings::{Settings, SignIn, limits_from_env, listen_address, sign_in_from_env};

pub static MIGRATOR: Migrator = sqlx::migrate!();
