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

use sqlx::migrate::Migrator;

pub use app::App;
pub use errors::ApiError;
pub use events::{Event, publish};
pub use health::ready;
pub use limits::Limits;
pub use logs::{start_logs, subscriber};
pub use server::{serve, serve_until, serve_with};
pub use settings::{Settings, limits_from_env, listen_address};

pub static MIGRATOR: Migrator = sqlx::migrate!();
