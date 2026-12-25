import os
import subprocess
import sys

import pytest


@pytest.fixture
def answer(monkeypatch):
    """Answer the command's questions as if typed at the keyboard."""
    def _answer(password, repeat=None, username="kim", email="kim@example.com"):
        typed = iter([username, email, "Kim", "Osei"])
        secrets = iter([password, password if repeat is None else repeat])
        monkeypatch.setattr("builtins.input", lambda prompt="": next(typed))
        monkeypatch.setattr("getpass.getpass", lambda prompt="": next(secrets))
    return _answer


def sign_in(client, password):
    return client.post("/api/auth/login", data={"username": "kim", "password": password})


def test_created_admin_can_sign_in_and_use_admin_pages(client, answer):
    from app.create_admin import main
    answer("a-long-password")

    main()

    token = sign_in(client, "a-long-password").json()["access_token"]
    users = client.get("/api/auth/users", headers={"Authorization": f"Bearer {token}"})
    assert [(u["username"], u["role"]) for u in users.json()] == [("kim", "admin")]


def test_works_before_the_server_has_ever_run(answer):
    from app.create_admin import main
    from app.database import engine
    from app.models import Base
    Base.metadata.drop_all(engine)
    answer("a-long-password")

    main()


def test_short_password_is_refused(client, answer):
    from app.create_admin import main
    answer("short")

    with pytest.raises(SystemExit) as stopped:
        main()

    assert "password" in str(stopped.value)
    assert sign_in(client, "short").status_code == 401


def test_mistyped_password_is_refused(client, answer):
    from app.create_admin import main
    answer("a-long-password", repeat="a-lonh-password")

    with pytest.raises(SystemExit):
        main()

    assert sign_in(client, "a-long-password").status_code == 401


def test_existing_username_is_left_alone(client, answer):
    from app.create_admin import main
    answer("a-long-password")
    main()
    answer("another-password", email="other@example.com")

    with pytest.raises(SystemExit) as stopped:
        main()

    assert "already" in str(stopped.value)
    assert sign_in(client, "a-long-password").status_code == 200


def test_password_hash_is_not_printed_with_default_settings(tmp_path):
    env = {k: v for k, v in os.environ.items() if k != "DEBUG"}
    env["DATABASE_URL"] = f"sqlite:///{(tmp_path / 'new.db').as_posix()}"
    script = (
        "import builtins, getpass\n"
        "typed = iter(['kim', 'kim@example.com', 'Kim', 'Osei'])\n"
        "builtins.input = lambda prompt='': next(typed)\n"
        "getpass.getpass = lambda prompt='': 'a-long-password'\n"
        "from app.create_admin import main\n"
        "main()\n"
    )

    result = subprocess.run([sys.executable, "-c", script], env=env, capture_output=True, text=True)

    assert "Admin 'kim' created" in result.stdout, result.stderr
    assert "$2b$" not in result.stdout + result.stderr
