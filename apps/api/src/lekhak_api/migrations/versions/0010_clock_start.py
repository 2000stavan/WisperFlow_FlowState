"""clock starts when the student starts, not at join (audit B2); presence for the live view (B3); joining PINs (B1)

Revision ID: 0010
Revises: 0009
Create Date: 2026-11-29 16:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("exam_sessions", schema=None) as batch_op:
        batch_op.add_column(sa.Column("clock_started_at", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("last_seen_at", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("unsynced", sa.Integer(), nullable=True))
    with op.batch_alter_table("students", schema=None) as batch_op:
        batch_op.add_column(sa.Column("pin_hash", sa.String(length=300), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("students", schema=None) as batch_op:
        batch_op.drop_column("pin_hash")
    with op.batch_alter_table("exam_sessions", schema=None) as batch_op:
        batch_op.drop_column("unsynced")
        batch_op.drop_column("last_seen_at")
        batch_op.drop_column("clock_started_at")
