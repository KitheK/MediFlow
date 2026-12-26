use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use tower::ServiceExt;

#[tokio::test]
async fn every_address_answers_501() {
    let request = Request::get("/patients").body(Body::empty()).unwrap();
    let answer = gateway::router().oneshot(request).await.unwrap();
    assert_eq!(answer.status(), StatusCode::NOT_IMPLEMENTED);
}
