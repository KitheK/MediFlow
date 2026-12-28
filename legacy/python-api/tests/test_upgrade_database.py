import os
from datetime import datetime, timezone

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import Session

from app.models import Base, User, UserRole
from app.upgrade_database import _config, needs_upgrade, same_type, upgrade_database
from conftest import empty_database


def new_engine(path):
    return create_engine(f"sqlite:///{path.as_posix()}")


ON_POSTGRES = bool(os.environ.get("TEST_DATABASE_URL"))
only_on_sqlite = pytest.mark.skipif(ON_POSTGRES, reason="copies a SQLite file")


@pytest.fixture
def engine(tmp_path):
    if ON_POSTGRES:
        empty_database()
        engine = create_engine(os.environ["TEST_DATABASE_URL"])
    else:
        engine = new_engine(tmp_path / "hospital.db")
    yield engine
    engine.dispose()
    if ON_POSTGRES:
        empty_database()


@pytest.fixture
def old_database(engine):
    with engine.begin() as connection:
        command.upgrade(_config(connection), "0001")
        connection.execute(text("DROP TABLE alembic_version"))
    with Session(engine) as db:
        db.add(User(
            username="kim", email="kim@example.com", hashed_password="not-a-real-hash",
            first_name="Kim", last_name="Osei", role=UserRole.ADMIN,
        ))
        db.commit()
    return engine


def test_empty_database_gets_every_table(engine):
    assert upgrade_database(engine) == "created"
    with engine.connect() as connection:
        context = MigrationContext.configure(connection, opts={"compare_type": same_type})
        assert compare_metadata(context, Base.metadata) == []


def test_database_made_before_upgrades_existed_keeps_its_account(old_database):
    assert needs_upgrade(old_database)
    assert upgrade_database(old_database) in ("upgraded", "already up to date")
    with Session(old_database) as db:
        assert [user.username for user in db.query(User)] == ["kim"]
    assert not needs_upgrade(old_database)


def test_running_it_twice_changes_nothing(engine):
    upgrade_database(engine)
    assert upgrade_database(engine) == "already up to date"


def test_someone_elses_database_is_refused_and_left_alone(engine):
    with engine.begin() as connection:
        connection.execute(text("CREATE TABLE users (id INTEGER)"))
    with pytest.raises(SystemExit) as stopped:
        upgrade_database(engine)
    assert "Nothing was changed" in str(stopped.value)
    assert "holds nothing you need" in str(stopped.value)
    assert inspect(engine).get_table_names() == ["users"]


@only_on_sqlite
def test_a_copy_is_kept_before_an_existing_database_changes(old_database, tmp_path):
    upgrade_database(old_database)

    [copy] = tmp_path.glob("hospital.before-*.db")
    before = new_engine(copy)
    with Session(before) as db:
        assert [user.username for user in db.query(User.username)] == ["kim"]
    assert "alembic_version" not in inspect(before).get_table_names()
    before.dispose()


def test_lock_time_keeps_its_hour(old_database):
    upgrade_database(old_database)
    ten_past_nine = datetime(2026, 1, 5, 9, 10, tzinfo=timezone.utc)
    with Session(old_database) as db:
        db.query(User).update({"locked_until": ten_past_nine})
        db.commit()
        assert db.query(User).one().locked_until.replace(tzinfo=None) == datetime(2026, 1, 5, 9, 10)


def test_account_with_an_old_lock_date_can_still_be_read(old_database):
    with old_database.begin() as connection:
        connection.execute(text("UPDATE users SET locked_until = '2026-01-05'"))
    upgrade_database(old_database)
    with Session(old_database) as db:
        assert db.query(User).one().locked_until is None


@only_on_sqlite
@pytest.mark.skipif(os.name == "nt", reason="Windows has no such file modes")
def test_the_copy_is_as_private_as_the_original(old_database, tmp_path):
    (tmp_path / "hospital.db").chmod(0o600)
    upgrade_database(old_database)
    [copy] = tmp_path.glob("hospital.before-*.db")
    assert copy.stat().st_mode & 0o777 == 0o600


def test_server_will_not_start_on_a_database_that_needs_upgrading():
    from app.main import app
    empty_database()
    with pytest.raises(RuntimeError, match="python -m app.upgrade_database"):
        with TestClient(app):
            pass
