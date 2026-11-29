"""Pilot requests from the public site (DEMO-B5, LND-071).

`pilot_requests` is a platform table: no `university_id`, no RLS. The app role gets
INSERT only, so the public endpoint can store a request but never read one back.

Revision ID: 0006
Revises: 0005
Create Date: 2026-11-29
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.db.tenancy import quote_ident
from app.settings import get_settings

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = get_settings().db_app_role


def upgrade() -> None:
    op.create_table(
        "pilot_requests",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("university_name", sa.String(length=200), nullable=False),
        sa.Column("city", sa.String(length=100), nullable=False),
        sa.Column("website", sa.String(length=200), nullable=True),
        sa.Column("contact_name", sa.String(length=200), nullable=False),
        sa.Column("contact_role", sa.String(length=16), nullable=False),
        sa.Column("email", sa.String(length=254), nullable=False),
        sa.Column("phone", sa.String(length=32), nullable=True),
        sa.Column("comment", sa.String(length=2000), nullable=True),
        sa.Column("language", sa.String(length=2), nullable=False),
        sa.Column("status", sa.String(length=16), server_default="new", nullable=False),
        sa.Column("consent_version", sa.String(length=32), nullable=False),
        sa.Column("consent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "contact_role IN ('rectorate', 'it', 'dean_office', 'curator', 'other')",
            name=op.f("ck_pilot_requests_contact_role"),
        ),
        sa.CheckConstraint(
            "language IN ('kk', 'ru', 'en')", name=op.f("ck_pilot_requests_language")
        ),
        sa.CheckConstraint(
            "status IN ('new', 'verified', 'approved', 'rejected', 'expired', 'withdrawn')",
            name=op.f("ck_pilot_requests_status"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_pilot_requests")),
    )
    op.execute(f"GRANT INSERT ON pilot_requests TO {quote_ident(APP_ROLE)}")


def downgrade() -> None:
    op.execute(f"REVOKE ALL ON pilot_requests FROM {quote_ident(APP_ROLE)}")
    op.drop_table("pilot_requests")
