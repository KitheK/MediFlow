mod identity;
mod rules;

pub use identity::{Actor, Role, Service, identify, protect};
pub use rules::{Denied, allow, allow_service};
