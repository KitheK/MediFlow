"""Create the database, or bring it up to date: python -m app.upgrade_database

Run it after getting new code, with the server stopped. It keeps every record.
"""
import sqlite3
from pathlib import Path

import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy.engine import Connection, Engine

FIRST_VERSION = "0001"

# The tables of version 0001. The server used to make these itself, without
# recording a version. Leave this list alone when tables are added.
FIRST_TABLES = frozenset({
    "admissions", "analytics_events", "beds", "cost_analyses", "departments",
    "discharges", "equipment", "patient_outcomes", "patients", "readmissions",
    "satisfaction_scores", "staff", "users",
})


def same_type(context, inspected_column, metadata_column, inspected_type, metadata_type):
    """SQLite has no ID type, so Alembic would report every ID column as changed."""
    if context.dialect.name == "sqlite" and isinstance(metadata_type, sa.Uuid):
        return False
    return None


def _config(connection: Connection | None = None) -> Config:
    config = Config()
    config.set_main_option("script_location", "app:migrations")
    config.attributes["connection"] = connection
    return config


def _version(connection: Connection) -> str | None:
    return MigrationContext.configure(connection).get_current_revision()


def _keep_a_copy(engine: Engine, newest: str) -> None:
    """Copy a SQLite file beside itself, never over an earlier copy."""
    if engine.dialect.name != "sqlite":
        print("No copy was made. Only SQLite databases are copied; back up others yourself.")
        return
    if engine.url.database in (None, "", ":memory:"):
        return
    original = Path(engine.url.database)
    copy = original.with_name(f"{original.stem}.before-{newest}.db")
    number = 2
    while copy.exists():
        copy = original.with_name(f"{original.stem}.before-{newest}-{number}.db")
        number += 1
    copy.touch(mode=0o600)
    copy.chmod(original.stat().st_mode)
    source, target = sqlite3.connect(original), sqlite3.connect(copy)
    try:
        source.backup(target)
    finally:
        source.close()
        target.close()
    print(f"Kept a copy of the database as it was: {copy}")


def needs_upgrade(engine: Engine) -> bool:
    with engine.connect() as connection:
        return _version(connection) != ScriptDirectory.from_config(_config()).get_current_head()


def upgrade_database(engine: Engine) -> str:
    """Return "created", "upgraded" or "already up to date"."""
    scripts = ScriptDirectory.from_config(_config())
    newest = scripts.get_current_head()
    with engine.connect() as connection:
        version = _version(connection)
        tables = set(sa.inspect(connection).get_table_names()) - {"alembic_version"}

    if version == newest:
        return "already up to date"
    if version and version not in {script.revision for script in scripts.walk_revisions()}:
        raise SystemExit(
            "This database was not made by this version of MediFlow. Nothing was changed. "
            "If it is yours, get the newest code first."
        )
    if not version and tables and not tables >= FIRST_TABLES:
        raise SystemExit(
            "This doesn't look like a MediFlow database. Nothing was changed. "
            "If it is new, left over from a setup that was interrupted, and holds nothing you need, "
            "delete it and run this again."
        )

    if tables:
        _keep_a_copy(engine, newest)
    with engine.begin() as connection:
        config = _config(connection)
        if tables and not version:
            command.stamp(config, FIRST_VERSION)
        command.upgrade(config, "head")
    return "upgraded" if tables else "created"


def main() -> None:
    from app.database import engine

    print(f"Database {upgrade_database(engine)}.")


if __name__ == "__main__":
    main()
