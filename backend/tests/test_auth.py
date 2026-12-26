from datetime import datetime, timedelta, timezone

import pytest

from app.database import SessionLocal
from app.models import User
from conftest import PASSWORD

REFUSED = (
    "Incorrect username or password. "
    "After 5 wrong tries, an account is locked for 15 minutes."
)


@pytest.fixture
def attempt(client):
    def _attempt(password, username="nurse-user"):
        return client.post("/api/auth/login", data={"username": username, "password": password})
    return _attempt


def change_accounts(**values):
    with SessionLocal() as db:
        db.query(User).update(values)
        db.commit()


@pytest.fixture
def end_lock():
    return lambda: change_accounts(
        locked_until=datetime.now(timezone.utc) - timedelta(seconds=1)
    )


def test_logged_in_user_can_read_their_own_profile(client, login):
    headers = login("nurse")

    profile = client.get("/api/auth/me", headers=headers).json()

    assert profile["username"] == "nurse-user"
    assert profile["role"] == "nurse"


def test_wrong_password_is_rejected(client, login):
    login("nurse")

    response = client.post(
        "/api/auth/login",
        data={"username": "nurse-user", "password": "not-the-password"},
    )

    assert response.status_code == 401


def test_fifth_try_can_still_succeed(login, attempt):
    login("nurse")
    for _ in range(4):
        attempt("wrong-password")
    assert attempt(PASSWORD).status_code == 200


def test_sixth_try_is_refused_even_with_the_right_password(login, attempt):
    login("nurse")
    for _ in range(5):
        attempt("wrong-password")
    assert attempt(PASSWORD).status_code == 401


def test_the_lock_lasts_15_minutes_and_more_tries_do_not_extend_it(login, attempt):
    login("nurse")
    for _ in range(5):
        attempt("wrong-password")
    with SessionLocal() as db:
        ends = db.query(User).one().locked_until
    left = ends.replace(tzinfo=timezone.utc) - datetime.now(timezone.utc)
    assert timedelta(minutes=14) < left <= timedelta(minutes=15)

    for _ in range(5):
        attempt("wrong-password")
    with SessionLocal() as db:
        assert db.query(User).one().locked_until == ends


def test_lock_ends_and_one_typo_does_not_bring_it_back(login, attempt, end_lock):
    login("nurse")
    for _ in range(5):
        attempt("wrong-password")
    end_lock()
    attempt("wrong-password")
    assert attempt(PASSWORD).status_code == 200


def test_signing_in_clears_earlier_wrong_tries(login, attempt):
    login("nurse")
    for _ in range(2):
        for _ in range(4):
            attempt("wrong-password")
        assert attempt(PASSWORD).status_code == 200


def test_reply_does_not_reveal_whether_an_account_exists(login, attempt):
    login("nurse")
    unknown = attempt("wrong-password", username="nobody")
    wrong = attempt("wrong-password")
    for _ in range(4):
        attempt("wrong-password")
    locked = attempt(PASSWORD)
    assert unknown.json() == wrong.json() == locked.json() == {"detail": REFUSED}


@pytest.mark.parametrize("state", ["unknown", "locked"])
def test_every_refusal_takes_the_time_of_a_password_check(login, attempt, monkeypatch, state):
    login("nurse")
    if state == "locked":
        change_accounts(locked_until=datetime.now(timezone.utc) + timedelta(minutes=5))
    checked = []
    monkeypatch.setattr("app.core.sign_in.verify_password", lambda *a: checked.append(a) or False)
    attempt("wrong-password", username="nobody" if state == "unknown" else "nurse-user")
    assert len(checked) == 1


def test_empty_count_is_treated_as_zero(login, attempt):
    login("nurse")
    change_accounts(failed_login_attempts=None)
    assert attempt("wrong-password").status_code == 401
    assert attempt(PASSWORD).status_code == 200


def test_switched_off_account_is_only_named_to_someone_with_its_password(login, attempt):
    login("nurse")
    change_accounts(is_active=False)
    assert attempt("wrong-password").json() == {"detail": REFUSED}
    assert attempt(PASSWORD).json() == {"detail": "Inactive user"}


def test_a_very_long_password_is_refused_like_any_other(login, attempt):
    login("nurse")
    for username in ("nurse-user", "nobody"):
        response = attempt("x" * 100, username=username)
        assert (response.status_code, response.json()) == (401, {"detail": REFUSED})


def test_refusing_a_locked_account_lets_go_of_its_row_at_once(login):
    """On PostgreSQL a row still reserved here would freeze the server on the next try."""
    from app.core.sign_in import check_sign_in

    login("nurse")
    change_accounts(locked_until=datetime.now(timezone.utc) + timedelta(minutes=5))
    with SessionLocal() as db:
        assert check_sign_in(db, "nurse-user", PASSWORD) is None
        assert not db.in_transaction()


def test_a_password_with_a_null_character_is_refused_like_any_other(login, attempt):
    login("nurse")
    for username in ("nurse-user", "nobody"):
        response = attempt("wrong\x00password", username=username)
        assert (response.status_code, response.json()) == (401, {"detail": REFUSED})


def test_an_error_during_sign_in_lets_go_of_the_row_at_once(login, monkeypatch):
    from app.core.sign_in import check_sign_in

    def broken(*_):
        raise ValueError("damaged hash")

    login("nurse")
    monkeypatch.setattr("app.core.sign_in.verify_password", broken)
    with SessionLocal() as db:
        with pytest.raises(ValueError):
            check_sign_in(db, "nurse-user", PASSWORD)
        assert not db.in_transaction()
