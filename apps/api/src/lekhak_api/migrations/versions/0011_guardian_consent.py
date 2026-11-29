"""a parent's or guardian's consent record for students under 18 (audit C7)

Revision ID: 0011
Revises: 0010
Create Date: 2026-11-29 20:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("students", schema=None) as batch_op:
        batch_op.add_column(sa.Column("minor", sa.Boolean(), nullable=True))
        batch_op.add_column(sa.Column("guardian_consent", sa.JSON(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("students", schema=None) as batch_op:
        batch_op.drop_column("guardian_consent")
        batch_op.drop_column("minor")
