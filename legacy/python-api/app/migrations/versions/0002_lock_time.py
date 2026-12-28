"""Store when an account's lock ends as a date and time, not only a date

Version: 0002
Follows: 0001
"""
from alembic import op
import sqlalchemy as sa

revision = '0002'
down_revision = '0001'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("UPDATE users SET locked_until = NULL")
    with op.batch_alter_table('users') as batch_op:
        batch_op.alter_column(
            'locked_until',
            existing_type=sa.Date(),
            type_=sa.DateTime(timezone=True),
            existing_nullable=True,
            postgresql_using='locked_until::timestamptz',
        )


def downgrade() -> None:
    with op.batch_alter_table('users') as batch_op:
        batch_op.alter_column(
            'locked_until',
            existing_type=sa.DateTime(timezone=True),
            type_=sa.Date(),
            existing_nullable=True,
            postgresql_using='locked_until::date',
        )
