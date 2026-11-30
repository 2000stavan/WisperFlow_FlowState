"""lesson mode quiz: how each quiz answer went, by section (anonymous), for the teacher

Revision ID: 0015
Revises: 0014
Create Date: 2026-11-30 20:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015"
down_revision: str | None = "0014"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "lesson_quiz_answers",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("lesson_id", sa.String(length=36), nullable=False),
        sa.Column("section", sa.Integer(), nullable=False),
        sa.Column("verdict", sa.String(length=8), nullable=False),
        sa.Column("created_at", sa.String(length=32), nullable=False),
        sa.ForeignKeyConstraint(["lesson_id"], ["lessons.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_lesson_quiz_answers_lesson_id", "lesson_quiz_answers", ["lesson_id"])


def downgrade() -> None:
    op.drop_index("ix_lesson_quiz_answers_lesson_id", table_name="lesson_quiz_answers")
    op.drop_table("lesson_quiz_answers")
