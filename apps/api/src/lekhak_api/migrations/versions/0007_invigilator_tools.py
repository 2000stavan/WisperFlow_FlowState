"""invigilator tools: pause and extra time, announcements, server submit, marks (TASKS 7.1, 7.2, 7.5, 7.6)

Revision ID: 0007
Revises: 0006
Create Date: 2026-11-28 20:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("exam_sessions", schema=None) as batch_op:
        batch_op.add_column(sa.Column("paused_at", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("timer_log", sa.JSON(), nullable=True))
        batch_op.add_column(sa.Column("submitted_by", sa.String(length=16), nullable=True))
        batch_op.add_column(sa.Column("marks", sa.JSON(), nullable=True))
    with op.batch_alter_table("exams", schema=None) as batch_op:
        batch_op.add_column(sa.Column("rubric", sa.JSON(), nullable=True))
    op.create_table(
        "announcements",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("exam_id", sa.String(length=36), sa.ForeignKey("exams.id", ondelete="CASCADE"), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("created_at", sa.String(length=32), nullable=False),
    )
    op.create_index("ix_announcements_exam_id", "announcements", ["exam_id"])


def downgrade() -> None:
    op.drop_index("ix_announcements_exam_id", table_name="announcements")
    op.drop_table("announcements")
    with op.batch_alter_table("exams", schema=None) as batch_op:
        batch_op.drop_column("rubric")
    with op.batch_alter_table("exam_sessions", schema=None) as batch_op:
        batch_op.drop_column("marks")
        batch_op.drop_column("submitted_by")
        batch_op.drop_column("timer_log")
        batch_op.drop_column("paused_at")
