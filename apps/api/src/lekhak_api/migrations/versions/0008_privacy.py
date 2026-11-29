"""privacy: data keys per session and student, audio retention, deletion log (TASKS 8.1, 8.2, 8.6)

Revision ID: 0008
Revises: 0007
Create Date: 2026-11-29 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008"
down_revision: str | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("exam_sessions", schema=None) as batch_op:
        batch_op.add_column(sa.Column("data_key", sa.LargeBinary(), nullable=True))
    with op.batch_alter_table("students", schema=None) as batch_op:
        batch_op.add_column(sa.Column("data_key", sa.LargeBinary(), nullable=True))
    with op.batch_alter_table("exams", schema=None) as batch_op:
        batch_op.add_column(sa.Column("audio_retention_days", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("closed_at", sa.String(length=32), nullable=True))
    with op.batch_alter_table("audio_clips", schema=None) as batch_op:
        batch_op.add_column(sa.Column("deleted_at", sa.String(length=32), nullable=True))
    op.create_table(
        "deletion_log",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("teacher_id", sa.String(length=36), sa.ForeignKey("teachers.id", ondelete="CASCADE"), nullable=False),
        sa.Column("exam_id", sa.String(length=36), nullable=True),
        sa.Column("exam_title", sa.String(length=200), nullable=True),
        sa.Column("session_id", sa.String(length=36), nullable=True),
        sa.Column("student", sa.String(length=200), nullable=True),
        sa.Column("what", sa.String(length=32), nullable=False),
        sa.Column("reason", sa.String(length=32), nullable=False),
        sa.Column("items", sa.Integer(), nullable=False),
        sa.Column("bytes", sa.Integer(), nullable=False),
        sa.Column("at", sa.String(length=32), nullable=False),
    )
    op.create_index("ix_deletion_log_teacher_id", "deletion_log", ["teacher_id"])


def downgrade() -> None:
    op.drop_index("ix_deletion_log_teacher_id", table_name="deletion_log")
    op.drop_table("deletion_log")
    with op.batch_alter_table("audio_clips", schema=None) as batch_op:
        batch_op.drop_column("deleted_at")
    with op.batch_alter_table("exams", schema=None) as batch_op:
        batch_op.drop_column("closed_at")
        batch_op.drop_column("audio_retention_days")
    with op.batch_alter_table("students", schema=None) as batch_op:
        batch_op.drop_column("data_key")
    with op.batch_alter_table("exam_sessions", schema=None) as batch_op:
        batch_op.drop_column("data_key")
