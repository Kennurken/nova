"""Tenancy foundation: universities, current_university_id(), buildings with RLS.

Revision ID: 0001
Revises:
Create Date: 2026-11-12
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.db.tenancy import (
    CREATE_CURRENT_UNIVERSITY_FN,
    CURRENT_UNIVERSITY_FN,
    CURRENT_UNIVERSITY_SQL,
    DROP_CURRENT_UNIVERSITY_FN,
    disable_tenant_rls,
    enable_tenant_rls,
    quote_ident,
)
from app.settings import get_settings

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = get_settings().db_app_role


def upgrade() -> None:
    op.execute(CREATE_CURRENT_UNIVERSITY_FN)
    op.execute(f"REVOKE ALL ON FUNCTION {CURRENT_UNIVERSITY_FN}() FROM PUBLIC")
    op.execute(f"GRANT EXECUTE ON FUNCTION {CURRENT_UNIVERSITY_FN}() TO {quote_ident(APP_ROLE)}")

    op.create_table(
        "universities",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("slug", sa.String(length=63), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_universities")),
        sa.UniqueConstraint("slug", name=op.f("uq_universities_slug")),
    )
    # Registry, not a tenant table: the owner manages it (RLS not forced), the app role
    # reads only the row of its current university and cannot write.
    op.execute("ALTER TABLE universities ENABLE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY university_self_read ON universities FOR SELECT "
        f"USING (id = {CURRENT_UNIVERSITY_SQL})"
    )
    op.execute(f"GRANT SELECT ON universities TO {quote_ident(APP_ROLE)}")

    op.create_table(
        "buildings",
        sa.Column("id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column(
            "university_id",
            sa.Uuid(),
            server_default=sa.text(CURRENT_UNIVERSITY_SQL),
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
            name=op.f("fk_buildings_university_id_universities"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_buildings")),
        sa.UniqueConstraint("university_id", "name", name=op.f("uq_buildings_university_id")),
    )
    op.create_index(op.f("ix_buildings_university_id"), "buildings", ["university_id"])
    enable_tenant_rls("buildings", APP_ROLE)


def downgrade() -> None:
    disable_tenant_rls("buildings", APP_ROLE)
    op.drop_index(op.f("ix_buildings_university_id"), table_name="buildings")
    op.drop_table("buildings")
    op.execute(f"REVOKE ALL ON universities FROM {quote_ident(APP_ROLE)}")
    op.drop_table("universities")
    op.execute(DROP_CURRENT_UNIVERSITY_FN)
