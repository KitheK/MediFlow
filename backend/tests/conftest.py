import os
import tempfile
from pathlib import Path

# Point the app at a throwaway database before anything imports it.
_db_dir = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_db_dir.name, 'test.db').as_posix()}"
os.environ["DEBUG"] = "false"

import pytest
from fastapi.testclient import TestClient


def empty_database():
    """Drop every table in the throwaway database, including the version record."""
    from sqlalchemy import text

    from app.database import engine
    from app.models import Base

    Base.metadata.drop_all(engine)
    with engine.begin() as connection:
        connection.execute(text("DROP TABLE IF EXISTS alembic_version"))


@pytest.fixture
def client():
    from app.database import engine
    from app.main import app
    from app.upgrade_database import upgrade_database

    empty_database()
    upgrade_database(engine)
    with TestClient(app) as test_client:
        yield test_client


PASSWORD = "correct-horse-1"


@pytest.fixture
def login(client):
    """Create a user with the given role and return their auth headers."""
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
    """POST as an admin, insisting the record was created."""
    def _post(path, body):
        response = client.post(path, json=body, headers=admin)
        assert response.status_code == 201, response.text
        return response.json()

    return _post


@pytest.fixture
def ward(post):
    """One department with one bed, and one registered patient."""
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
