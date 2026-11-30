"""results imported from an offline exam box (audit B8)

Revision ID: 0013
Revises: 0012
Create Date: 2026-11-29 23:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0013"
down_revision: str | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "box_imports",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("teacher_id", sa.String(length=36), nullable=False),
        sa.Column("key_id", sa.String(length=64), nullable=False),
        sa.Column("exam_title", sa.String(length=200), nullable=False),
        sa.Column("imported_at", sa.String(length=32), nullable=False),
        sa.Column("exported_at", sa.String(length=32), nullable=False),
        sa.Column("results", sa.Integer(), nullable=False),
        sa.Column("bundle_enc", sa.LargeBinary(), nullable=False),
        sa.Column("data_key", sa.LargeBinary(), nullable=True),
        sa.ForeignKeyConstraint(["teacher_id"], ["teachers.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_box_imports_teacher_id"), "box_imports", ["teacher_id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_box_imports_teacher_id"), table_name="box_imports")
    op.drop_table("box_imports")
