import os
import tempfile
from pathlib import Path

_db_dir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)


def _prepare_postgres(url):
    from sqlalchemy import create_engine, text
    from sqlalchemy.engine import make_url

    target = make_url(url)
    if target.host not in ("localhost", "127.0.0.1", "::1") or not (target.database or "").endswith("_test"):
        raise RuntimeError("TEST_DATABASE_URL must name a local database whose name ends in _test")
    admin = create_engine(target.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as connection:
        exists = connection.execute(
            text("SELECT 1 FROM pg_database WHERE datname = :name"), {"name": target.database}
        ).scalar()
        if not exists:
            connection.execute(text(f'CREATE DATABASE "{target.database}"'))
    admin.dispose()


_test_url = os.environ.get("TEST_DATABASE_URL")
if _test_url:
    _prepare_postgres(_test_url)
    os.environ["DATABASE_URL"] = _test_url
    os.environ["SECRET_KEY"] = "test-only-key-" + "x" * 32
else:
    os.environ["DATABASE_URL"] = f"sqlite:///{Path(_db_dir.name, 'test.db').as_posix()}"
os.environ["DEBUG"] = "false"

import pytest
from fastapi.testclient import TestClient


def empty_database():
    from sqlalchemy import text

    from app.database import engine
    from app.models import Base

    Base.metadata.drop_all(engine)
    with engine.begin() as connection:
        connection.execute(text("DROP TABLE IF EXISTS alembic_version"))


def allow_old_records_with_missing_beds(engine):
    if engine.dialect.name != "postgresql":
        return
    from sqlalchemy import text

    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE admissions DROP CONSTRAINT admissions_bed_id_fkey"))


@pytest.fixture
def client():
    from app.database import engine
    from app.main import app
    from app.upgrade_database import upgrade_database

    empty_database()
    upgrade_database(engine)
    allow_old_records_with_missing_beds(engine)
    with TestClient(app) as test_client:
        yield test_client


PASSWORD = "correct-horse-1"


@pytest.fixture
def login(client):
    from app.core.security import get_password_hash
    from app.database import SessionLocal
    from app.models.user import User, UserRole

    def _login(role):
        with SessionLocal() as db:
            db.add(User(
                username=f"{role}-user",
                email=f"{role}@example.com",
                hashed_password=get_password_hash(PASSWORD),
                first_name="Test",
                last_name="User",
                role=UserRole(role),
            ))
            db.commit()
        response = client.post(
            "/api/auth/login",
            data={"username": f"{role}-user", "password": PASSWORD},
        )
        assert response.status_code == 200, response.text
        return {"Authorization": f"Bearer {response.json()['access_token']}"}

    return _login


@pytest.fixture
def admin(login):
    return login("admin")


@pytest.fixture
def post(client, admin):
    def _post(path, body):
        response = client.post(path, json=body, headers=admin)
        assert response.status_code == 201, response.text
        return response.json()

    return _post


@pytest.fixture
def ward(post):
    department = post("/api/resources/departments", {
        "name": "Cardiology", "department_type": "cardiology",
    })
    bed = post("/api/resources/beds", {
        "bed_number": "C-001", "department_id": department["id"],
    })
    patient = post("/api/patients/", {
        "patient_id": "PAT000001", "first_name": "Alice", "last_name": "Johnson",
        "date_of_birth": "1990-01-01", "gender": "female",
    })
    return {"department": department["id"], "bed": bed["id"], "patient": patient["id"]}
