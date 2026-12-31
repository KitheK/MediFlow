mod events;
mod model;
mod routes;

use sqlx::migrate::Migrator;

pub use events::on_event;
pub use routes::router;

pub static MIGRATOR: Migrator = sqlx::migrate!();
