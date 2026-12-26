import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.startup_checks import secret_key_problem

REAL_KEY = "k" * 48


def test_server_starts_and_reports_healthy(client):
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json()["status"] == "healthy"


@pytest.mark.parametrize("changes, refused", [
    ({}, False),
    ({"ALLOWED_ORIGINS": ["http://localhost:3100", "http://127.0.0.1:3000"]}, False),
    ({"ENVIRONMENT": "production"}, True),
    ({"DATABASE_URL": "postgresql://db/mediflow"}, True),
    ({"ALLOWED_ORIGINS": ["https://mediflow.example.com"]}, True),
    ({"ALLOWED_ORIGINS": ["http://localhost:3000", "https://localhost.example.com"]}, True),
    ({"ALLOWED_ORIGINS": ["*"]}, True),
    ({"ENVIRONMENT": "production", "SECRET_KEY": "your-secret-key-change-in-production"}, True),
    ({"ENVIRONMENT": "production", "SECRET_KEY": "a-long-random-value"}, True),
    ({"ENVIRONMENT": "production", "SECRET_KEY": ""}, True),
    ({"ENVIRONMENT": "production", "SECRET_KEY": "your-super-secret-key-here"}, True),
    ({"ENVIRONMENT": "production", "SECRET_KEY": "<your own key, see Configuration>"}, True),
    ({"ENVIRONMENT": "production", "SECRET_KEY": "k" * 31}, True),
    ({"ENVIRONMENT": "production", "SECRET_KEY": REAL_KEY}, False),
])
def test_example_key_is_only_for_this_computer(changes, refused):
    values = {
        "ENVIRONMENT": "local", "DATABASE_URL": "sqlite:///./mediflow.db",
        "ALLOWED_ORIGINS": ["http://localhost:3000"], "SECRET_KEY": "your-secret-key-here",
    }
    problem = secret_key_problem(Settings(_env_file=None, **{**values, **changes}))
    assert (problem is not None) == refused


def test_server_stops_when_the_key_is_unsafe(monkeypatch):
    from app.main import app
    monkeypatch.setattr("app.main.settings.ENVIRONMENT", "production")
    monkeypatch.setattr("app.main.settings.SECRET_KEY", "your-secret-key-here")
    with pytest.raises(RuntimeError, match="SECRET_KEY"):
        with TestClient(app):
            pass
