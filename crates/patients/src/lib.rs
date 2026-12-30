mod contacts;
mod events;
mod model;
mod routes;
mod store;

use sqlx::migrate::Migrator;

pub use events::on_event;
pub use model::today_furthest_ahead;
pub use routes::router;

pub static MIGRATOR: Migrator = sqlx::migrate!();
