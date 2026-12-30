use access::{Actor, Role, Service, protect_with};
use axum::{
    Router,
    body::Body,
    http::{Request, StatusCode},
    routing::get,
};
use ed25519_dalek::SigningKey;
use jsonwebtoken::{Algorithm, EncodingKey, Header, encode};
use platform::SignIn;
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;
use uuid::Uuid;
use wiremock::{Mock, MockServer, ResponseTemplate, matchers::path};

const ISSUER: &str = "https://sign-in.test/realms/mediflow";
const PERSON: Uuid = Uuid::from_u128(0x101);
const HOSPITAL: Uuid = Uuid::from_u128(0x1);
const PKCS8_START: [u8; 16] = [
    0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20,
];
const RSA_PUBLIC: &str = concat!(
    "qA4eH4U01LHnNGhEkyt81UOz0yqNV3AAki-",
    "7MbX69ceIfjAOx7k3W8971hT3hZ0iT4rG0J_XRTnFckGP4hG7e23Y16Q3HUFvTGE_dlX5YcVsuR-",
    "c2mGErcvcxDOn9gHh0m-AH4589AJzf-eifaK6y7C7hCLtpSLZEHiwl8B1_J7RNwu3RRsoqBayv9YZokwu72uEwHQ",
    "Sc9KTAPGjqkpiEnGQdrBMb5KNRzm40nSs_CKb6pRd6zTcxjMITxLx2TQhPImuaoOwuImdaqUhg0UNDWvgwyu9SMk",
    "xPfRpdMe78ntPg1hndvGnXfRltyyu8IfOyWzN5NkjEAWfuT1LIMZvgw",
);
const RSA_TOKEN: &str = concat!(
    "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCIsImtpZCI6InJzYSJ9.eyJpc3MiOiJodHRwczovL3NpZ24taW4udGV",
    "zdC9yZWFsbXMvbWVkaWZsb3ciLCJhdWQiOiJtZWRpZmxvdyIsImF6cCI6Im1lZGlmbG93LXdlYiIsImV4cCI6NDE",
    "wMjQ0NDgwMCwic3ViIjoiMDAwMDAwMDAtMDAwMC0wMDAwLTAwMDAtMDAwMDAwMDAwMTAxIiwiaG9zcGl0YWxfaWQ",
    "iOiIwMDAwMDAwMC0wMDAwLTAwMDAtMDAwMC0wMDAwMDAwMDAwMDEiLCJyZWFsbV9hY2Nlc3MiOnsicm9sZXMiOls",
    "ibnVyc2UiXX19.KVt85uQExkHaV6G4vW1rt-",
    "0IPpuJ8r3TNXifeDd8NFVCdQaNYZ7GWGyYyFvZ9_6L8uZGOKhHuX-_edNhcruZ_WUOKLs_EEnrtDYfEf14wXEAsW",
    "fH1z2EZwTfJNuR5ibYFOjBfVwfSkre7L8IE480LCbgoPNpKnharedomHqtE5A4li3OSxiiPmSqNexOCdr54LV091",
    "06ek4UeOzEN8g6t6aVr8f1CLW0y-",
    "biuCfLJ9zG4aOjZsGEsWvoyHWfzKWkD_7pz2k9huGeioOTI72brbqbz3cWO4yt_pW95alVmKU8u__QfJB06u0x9x",
    "Ztm2IUy4KSsP-kk3d4yye_V9noOQ",
);

fn base64url(bytes: &[u8]) -> String {
    const LETTERS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut text = String::new();
    for chunk in bytes.chunks(3) {
        let whole = chunk
            .iter()
            .fold(0_usize, |all, byte| all << 8 | usize::from(*byte))
            << (8 * (3 - chunk.len()));
        for place in 0..=chunk.len() {
            text.push(char::from(LETTERS[whole >> (18 - 6 * place) & 63]));
        }
    }
    text
}

fn public(id: &str, seed: u8) -> Value {
    let key = SigningKey::from_bytes(&[seed; 32]).verifying_key();
    json!({ "kid": id, "kty": "OKP", "crv": "Ed25519", "alg": "EdDSA", "use": "sig", "x": base64url(key.as_bytes()) })
}

fn signed(id: &str, seed: u8, claims: &Value) -> String {
    let mut header = Header::new(Algorithm::EdDSA);
    header.kid = Some(id.into());
    let key = [&PKCS8_START[..], &[seed; 32]].concat();
    encode(&header, claims, &EncodingKey::from_ed_der(&key)).unwrap()
}

fn in_minutes(minutes: i64) -> i64 {
    chrono::Utc::now().timestamp() + minutes * 60
}

fn claims(changes: Value) -> Value {
    let mut claims = json!({
        "iss": ISSUER, "aud": ["mediflow", "account"], "azp": "mediflow-web", "exp": in_minutes(5),
        "sub": PERSON, "hospital_id": HOSPITAL,
        "realm_access": { "roles": ["offline_access", "doctor", "default-roles-mediflow"] },
    });
    for (name, value) in changes.as_object().unwrap() {
        claims[name] = value.clone();
    }
    claims
}

async fn keys(keys: Vec<Value>) -> MockServer {
    let server = MockServer::start().await;
    Mock::given(path("/certs"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "keys": keys })))
        .mount(&server)
        .await;
    server
}

async fn routes(db: PgPool, server: &MockServer) -> Router {
    let routes = Router::new()
        .route(
            "/person",
            get(async |actor: Actor| {
                assert!(actor.emergency_reason.is_none());
                format!("{} {:?} {:?}", actor.person, actor.role, actor.hospital)
            }),
        )
        .route("/service", get(async |service: Service| service.name))
        .route("/open", get(async || "open"));
    let sign_in = SignIn {
        issuer: ISSUER.into(),
        keys_url: format!("{}/certs", server.uri()),
    };
    protect_with(routes, platform::testing::app(db).await, Some(sign_in))
}

async fn ask(routes: &Router, address: &str, token: &str) -> (StatusCode, String) {
    let request = Request::get(address)
        .header("authorization", format!("Bearer {token}"))
        .body(Body::empty())
        .unwrap();
    let answer = routes.clone().oneshot(request).await.unwrap();
    let status = answer.status();
    let body = axum::body::to_bytes(answer.into_body(), 10_000)
        .await
        .unwrap();
    (status, String::from_utf8(body.to_vec()).unwrap())
}

#[sqlx::test(migrations = false)]
async fn a_token_says_who_the_person_is(db: PgPool) {
    let server = keys(vec![json!({ "kty": "new-kind" }), public("one", 1)]).await;
    let routes = routes(db, &server).await;
    let token = signed("one", 1, &claims(json!({})));
    let expected = format!("{PERSON} {:?} {:?}", Role::Doctor, Some(HOSPITAL));
    assert_eq!(
        ask(&routes, "/person", &token).await,
        (StatusCode::OK, expected)
    );
    assert_eq!(
        ask(&routes, "/service", &token).await.0,
        StatusCode::UNAUTHORIZED
    );
    ask(&routes, "/person", &token).await;
    assert_eq!(server.received_requests().await.unwrap().len(), 1);
}

#[sqlx::test(migrations = false)]
async fn a_token_signed_the_way_keycloak_signs_is_read(db: PgPool) {
    let key = json!({ "kid": "rsa", "kty": "RSA", "alg": "RS256", "use": "sig", "e": "AQAB", "n": RSA_PUBLIC });
    let server = keys(vec![key]).await;
    let routes = routes(db, &server).await;
    let expected = format!("{PERSON} {:?} {:?}", Role::Nurse, Some(HOSPITAL));
    assert_eq!(
        ask(&routes, "/person", RSA_TOKEN).await,
        (StatusCode::OK, expected)
    );
    let (start, signature) = RSA_TOKEN.rsplit_once('.').unwrap();
    let changed: String = signature.chars().rev().collect();
    let status = ask(&routes, "/person", &format!("{start}.{changed}")).await.0;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

#[sqlx::test(migrations = false)]
async fn a_service_is_known_by_its_own_client(db: PgPool) {
    let server = keys(vec![public("one", 1)]).await;
    let routes = routes(db, &server).await;
    for name in ["core", "mpi", "pass", "worker"] {
        let client = format!("mediflow-{name}");
        let token = signed("one", 1, &claims(json!({ "azp": client })));
        assert_eq!(
            ask(&routes, "/service", &token).await,
            (StatusCode::OK, name.into())
        );
        assert_eq!(
            ask(&routes, "/person", &token).await.0,
            StatusCode::UNAUTHORIZED
        );
    }
}

#[sqlx::test(migrations = false)]
async fn a_token_that_is_not_ours_or_not_clear_is_refused(db: PgPool) {
    let server = keys(vec![public("one", 1)]).await;
    let routes = routes(db, &server).await;
    for changes in [
        json!({ "exp": in_minutes(-2) }),
        json!({ "exp": null }),
        json!({ "iss": "https://elsewhere.test/realms/mediflow" }),
        json!({ "aud": "account" }),
        json!({ "aud": null }),
        json!({ "nbf": in_minutes(5) }),
        json!({ "azp": "mediflow-enrol" }),
        json!({ "azp": "worker" }),
        json!({ "sub": "kim" }),
        json!({ "hospital_id": "north" }),
        json!({ "realm_access": { "roles": [] } }),
        json!({ "realm_access": { "roles": ["nurse", "admin"] } }),
    ] {
        let token = signed("one", 1, &claims(changes.clone()));
        let status = ask(&routes, "/person", &token).await.0;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{changes}");
    }
    for token in [
        signed("one", 2, &claims(json!({}))),
        signed("two", 2, &claims(json!({}))),
        "made-up".into(),
    ] {
        assert_eq!(
            ask(&routes, "/person", &token).await.0,
            StatusCode::UNAUTHORIZED
        );
    }
}

#[sqlx::test(migrations = false)]
async fn a_token_signed_with_a_shared_secret_is_refused(db: PgPool) {
    let server = keys(vec![public("one", 1)]).await;
    let routes = routes(db, &server).await;
    let mut header = Header::new(Algorithm::HS256);
    header.kid = Some("one".into());
    let public = SigningKey::from_bytes(&[1; 32]).verifying_key();
    let key = EncodingKey::from_secret(public.as_bytes()).unwrap();
    let token = encode(&header, &claims(json!({})), &key).unwrap();
    assert_eq!(
        ask(&routes, "/person", &token).await.0,
        StatusCode::UNAUTHORIZED
    );
}

#[sqlx::test(migrations = false)]
async fn strange_keys_do_not_flood_the_sign_in_server(db: PgPool) {
    let server = keys(vec![public("one", 1)]).await;
    let routes = routes(db, &server).await;
    for id in 0..20 {
        let token = signed(&format!("strange-{id}"), 2, &claims(json!({})));
        ask(&routes, "/person", &token).await;
    }
    assert_eq!(server.received_requests().await.unwrap().len(), 1);
}

#[sqlx::test(migrations = false)]
async fn without_any_keys_a_token_gets_503_and_an_open_address_still_works(db: PgPool) {
    let server = MockServer::start().await;
    let routes = routes(db, &server).await;
    let token = signed("one", 1, &claims(json!({})));
    let status = ask(&routes, "/person", &token).await.0;
    assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(ask(&routes, "/open", &token).await.0, StatusCode::OK);
}

#[sqlx::test(migrations = false)]
async fn an_old_token_does_not_close_an_open_address(db: PgPool) {
    let server = keys(vec![public("one", 1)]).await;
    let routes = routes(db, &server).await;
    let old = signed("one", 1, &claims(json!({ "exp": in_minutes(-60) })));
    assert_eq!(ask(&routes, "/open", &old).await.0, StatusCode::OK);
}

#[sqlx::test(migrations = false)]
async fn the_word_bearer_may_be_in_any_case(db: PgPool) {
    let server = keys(vec![public("one", 1)]).await;
    let routes = routes(db, &server).await;
    let token = signed("one", 1, &claims(json!({})));
    for word in ["bearer", "BEARER"] {
        let request = Request::get("/person")
            .header("authorization", format!("{word} {token}"))
            .body(Body::empty())
            .unwrap();
        let answer = routes.clone().oneshot(request).await.unwrap();
        assert_eq!(answer.status(), StatusCode::OK);
    }
}
