mod entry;
mod events;
mod routes;

use sqlx::migrate::Migrator;

pub use entry::{Action, Entry, Logged, recent, record};
pub use events::on_event;
pub use routes::router;

pub static MIGRATOR: Migrator = sqlx::migrate!();
