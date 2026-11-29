"""the student's rating and complaint after submitting (survey S10)

Revision ID: 0012
Revises: 0011
Create Date: 2026-11-29 22:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012"
down_revision: str | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("exam_sessions", schema=None) as batch_op:
        batch_op.add_column(sa.Column("feedback_rating", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("feedback_enc", sa.LargeBinary(), nullable=True))
        batch_op.add_column(sa.Column("feedback_at", sa.String(length=32), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("exam_sessions", schema=None) as batch_op:
        batch_op.drop_column("feedback_at")
        batch_op.drop_column("feedback_enc")
        batch_op.drop_column("feedback_rating")
