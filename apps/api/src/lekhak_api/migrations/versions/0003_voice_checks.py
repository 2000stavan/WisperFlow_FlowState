"""voice consent, voiceprints and per-clip voice scores

Revision ID: 0003
Revises: 0002
Create Date: 2026-11-28 23:30:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("students", schema=None) as batch_op:
        batch_op.add_column(sa.Column("voice_consent", sa.String(length=16), nullable=True))
        batch_op.add_column(sa.Column("voice_consent_at", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("voice_consent_version", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("voiceprint_enc", sa.LargeBinary(), nullable=True))
        batch_op.add_column(sa.Column("voiceprint_at", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("voiceprint_seconds", sa.Float(), nullable=True))
        batch_op.add_column(sa.Column("voiceprint_spoof", sa.Float(), nullable=True))
    with op.batch_alter_table("transcripts", schema=None) as batch_op:
        batch_op.add_column(sa.Column("seconds", sa.Float(), nullable=True))
        batch_op.add_column(sa.Column("voice_similarity", sa.Float(), nullable=True))
        batch_op.add_column(sa.Column("spoof_score", sa.Float(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("transcripts", schema=None) as batch_op:
        batch_op.drop_column("spoof_score")
        batch_op.drop_column("voice_similarity")
        batch_op.drop_column("seconds")
    with op.batch_alter_table("students", schema=None) as batch_op:
        for column in (
            "voiceprint_spoof",
            "voiceprint_seconds",
            "voiceprint_at",
            "voiceprint_enc",
            "voice_consent_version",
            "voice_consent_at",
            "voice_consent",
        ):
            batch_op.drop_column(column)
