"""Floor plans (B6): one drawn plan per building floor for the map and its editor.

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-19
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

from app.db.tenancy import disable_tenant_rls, enable_tenant_rls
from app.settings import get_settings

revision: str = "0012"
down_revision: str | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = get_settings().db_app_role


def _same_university(column: str, target: str, ondelete: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["university_id", column],
        [f"{target}.university_id", f"{target}.id"],
        name=f"fk_floor_plans_{column}_same_university",
        ondelete=ondelete,
    )


def upgrade() -> None:
    op.create_table(
        "floor_plans",
        sa.Column("building_id", sa.Uuid(), nullable=False),
        sa.Column("floor", sa.SmallInteger(), nullable=False),
        sa.Column("width", sa.Integer(), nullable=False),
        sa.Column("height", sa.Integer(), nullable=False),
        sa.Column("shapes", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_by", sa.Uuid(), nullable=False),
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
            name=op.f("fk_floor_plans_university_id_universities"),
            ondelete="RESTRICT",
        ),
        _same_university("building_id", "buildings", "CASCADE"),
        _same_university("updated_by", "users", "RESTRICT"),
        sa.CheckConstraint("floor BETWEEN -99 AND 999", name=op.f("ck_floor_plans_floor")),
        sa.CheckConstraint("width > 0 AND height > 0", name=op.f("ck_floor_plans_size")),
        sa.CheckConstraint("revision >= 1", name=op.f("ck_floor_plans_revision")),
        sa.CheckConstraint(
            "jsonb_typeof(shapes) = 'array'", name=op.f("ck_floor_plans_shapes_array")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_floor_plans")),
        sa.UniqueConstraint("university_id", "building_id", "floor", name="uq_floor_plans_floor"),
    )
    op.create_index(op.f("ix_floor_plans_university_id"), "floor_plans", ["university_id"])
    enable_tenant_rls("floor_plans", APP_ROLE)


def downgrade() -> None:
    disable_tenant_rls("floor_plans", APP_ROLE)
    op.drop_table("floor_plans")
