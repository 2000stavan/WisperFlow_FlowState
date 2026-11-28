"""two speech engines: which engine heard each transcript, and the local engine's second opinion (TASKS 5.3, 5.4)

Revision ID: 0005
Revises: 0004
Create Date: 2026-11-29 14:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("transcripts", schema=None) as batch_op:
        batch_op.add_column(sa.Column("provider", sa.String(length=48), nullable=True))
        batch_op.add_column(sa.Column("second_text_enc", sa.LargeBinary(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("transcripts", schema=None) as batch_op:
        for column in ("second_text_enc", "provider"):
            batch_op.drop_column(column)
