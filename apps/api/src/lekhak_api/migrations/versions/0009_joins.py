"""count joins per exam session (one device at a time); second-voice seconds per clip (TASKS 3.6)

Revision ID: 0009
Revises: 0008
Create Date: 2026-11-29 14:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("exam_sessions", schema=None) as batch_op:
        # Sessions from before this change were joined at least once.
        batch_op.add_column(sa.Column("joins", sa.Integer(), nullable=False, server_default="1"))
        batch_op.add_column(sa.Column("last_joined_at", sa.String(length=32), nullable=True))
    with op.batch_alter_table("transcripts", schema=None) as batch_op:
        batch_op.add_column(sa.Column("second_voice_seconds", sa.Float(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("transcripts", schema=None) as batch_op:
        batch_op.drop_column("second_voice_seconds")
    with op.batch_alter_table("exam_sessions", schema=None) as batch_op:
        batch_op.drop_column("last_joined_at")
        batch_op.drop_column("joins")
