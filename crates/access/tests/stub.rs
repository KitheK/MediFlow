use access::{Actor, Denied, Role, Service, allow, allow_service, protect};
use axum::{
    Router,
    body::Body,
    http::{Request, StatusCode},
    response::IntoResponse,
    routing::get,
};
use sqlx::PgPool;
use tower::ServiceExt;
use uuid::Uuid;

fn nurse() -> Actor {
    Actor {
        person: Uuid::now_v7(),
        role: Role::Nurse,
        hospital: Some(Uuid::now_v7()),
        emergency_reason: None,
    }
}

async fn ask(db: PgPool, request: Request<Body>) -> StatusCode {
    let routes = Router::new()
        .route("/person", get(async |_: Actor| "a person"))
        .route("/service", get(async |_: Service| "a service"));
    protect(routes, platform::testing::app(db).await)
        .oneshot(request)
        .await
        .unwrap()
        .status()
}

#[sqlx::test(migrations = false)]
async fn a_request_with_no_identity_gets_401(db: PgPool) {
    for address in ["/person", "/service"] {
        let request = Request::get(address)
            .header("authorization", "Bearer made-up")
            .body(Body::empty())
            .unwrap();
        assert_eq!(ask(db.clone(), request).await, StatusCode::UNAUTHORIZED);
    }
}

#[sqlx::test(migrations = false)]
async fn a_handler_gets_the_actor_or_the_service(db: PgPool) {
    let person = Request::get("/person")
        .extension(nurse())
        .body(Body::empty())
        .unwrap();
    assert_eq!(ask(db.clone(), person).await, StatusCode::OK);

    let service = Service {
        name: "pass".into(),
    };
    let service = Request::get("/service")
        .extension(service)
        .body(Body::empty())
        .unwrap();
    assert_eq!(ask(db, service).await, StatusCode::OK);
}

#[sqlx::test(migrations = false)]
async fn a_service_is_not_a_person(db: PgPool) {
    let request = Request::get("/person")
        .extension(Service {
            name: "pass".into(),
        })
        .body(Body::empty())
        .unwrap();
    assert_eq!(ask(db, request).await, StatusCode::UNAUTHORIZED);
}

#[test]
fn an_operation_with_no_rule_is_refused() {
    assert!(allow(&nurse(), "patients.read", None).is_err());
    let service = Service { name: "mpi".into() };
    assert!(allow_service(&service, "patients.match").is_err());
    assert_eq!(Denied.into_response().status(), StatusCode::FORBIDDEN);
}
