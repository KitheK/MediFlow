"""Tells Alembic which database and which tables to use.

Run it through app.upgrade_database, which hands over the open connection.
"""
from alembic import context

from app.models import Base
from app.upgrade_database import same_type

context.configure(
    connection=context.config.attributes["connection"],
    target_metadata=Base.metadata,
    render_as_batch=True,  # SQLite can only change a column by rebuilding its table
    compare_type=same_type,
)

with context.begin_transaction():
    context.run_migrations()
