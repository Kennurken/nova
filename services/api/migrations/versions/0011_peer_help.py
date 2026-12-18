"""Peer help (DF12): marks of help between classmates.

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.db.tenancy import disable_tenant_rls, enable_tenant_rls
from app.settings import get_settings

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = get_settings().db_app_role
STATUSES = "status IN ('pending', 'confirmed', 'declined', 'revoked')"


def _same_university(column: str, target: str, ondelete: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["university_id", column],
        [f"{target}.university_id", f"{target}.id"],
        name=f"fk_peer_help_{column}_same_university",
        ondelete=ondelete,
    )


def upgrade() -> None:
    op.create_table(
        "peer_help",
        sa.Column("helper_id", sa.Uuid(), nullable=False),
        sa.Column("helped_id", sa.Uuid(), nullable=False),
        sa.Column("subject_id", sa.Uuid(), nullable=False),
        sa.Column("note", sa.String(length=200), server_default=sa.text("''"), nullable=False),
        sa.Column(
            "status", sa.String(length=16), server_default=sa.text("'pending'"), nullable=False
        ),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_by", sa.Uuid(), nullable=True),
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column(
            "university_id",
            sa.Uuid(),
            server_default=sa.text("current_university_id()"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["university_id"],
            ["universities.id"],
            name=op.f("fk_peer_help_university_id_universities"),
            ondelete="RESTRICT",
        ),
        _same_university("helper_id", "users", "CASCADE"),
        _same_university("helped_id", "users", "CASCADE"),
        _same_university("subject_id", "subjects", "RESTRICT"),
        _same_university("revoked_by", "users", "RESTRICT"),
        sa.CheckConstraint("helper_id <> helped_id", name=op.f("ck_peer_help_not_self")),
        sa.CheckConstraint(STATUSES, name=op.f("ck_peer_help_status")),
        sa.CheckConstraint("char_length(note) <= 200", name=op.f("ck_peer_help_note_length")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_peer_help")),
    )
    op.create_index(op.f("ix_peer_help_university_id"), "peer_help", ["university_id"])
    op.create_index("ix_peer_help_helper_created", "peer_help", ["helper_id", "created_at"])
    op.create_index("ix_peer_help_helped_created", "peer_help", ["helped_id", "created_at"])
    enable_tenant_rls("peer_help", APP_ROLE)


def downgrade() -> None:
    disable_tenant_rls("peer_help", APP_ROLE)
    op.drop_table("peer_help")
