use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use sqlx::PgPool;
use tower::ServiceExt;

#[sqlx::test(migrator = "findings::MIGRATOR")]
async fn the_address_answers_501(db: PgPool) {
    let answer = findings::router()
        .with_state(platform::testing::app(db).await)
        .oneshot(Request::get("/findings").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(answer.status(), StatusCode::NOT_IMPLEMENTED);
}

#[sqlx::test(migrator = "findings::MIGRATOR")]
async fn the_migrations_stay_in_their_own_schema(db: PgPool) {
    assert_eq!(platform::testing::schemas(&db).await, ["findings"]);
}

#[sqlx::test(migrator = "findings::MIGRATOR")]
async fn an_event_is_refused_until_it_is_handled(db: PgPool) {
    let app = platform::testing::app(db).await;
    assert!(
        findings::on_event(&app, &platform::testing::event())
            .await
            .is_err()
    );
}
