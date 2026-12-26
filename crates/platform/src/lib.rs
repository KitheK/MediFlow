mod app;
mod events;
mod logs;
mod server;
mod settings;
#[cfg(feature = "testing")]
pub mod testing;

use sqlx::migrate::Migrator;

pub use app::App;
pub use events::{Event, publish};
pub use logs::start_logs;
pub use server::serve;
pub use settings::{Settings, listen_address};

pub static MIGRATOR: Migrator = sqlx::migrate!();
