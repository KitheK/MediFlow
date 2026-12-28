from alembic import context

from app.models import Base
from app.upgrade_database import same_type

context.configure(
    connection=context.config.attributes["connection"],
    target_metadata=Base.metadata,
    render_as_batch=True,
    compare_type=same_type,
)

with context.begin_transaction():
    context.run_migrations()
