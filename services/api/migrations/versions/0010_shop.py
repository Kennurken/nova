"""Cosmetics shop (DF7): purchases and equipped items.

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.schema import SchemaItem

from app.db.tenancy import disable_tenant_rls, enable_tenant_rls
from app.settings import get_settings

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = get_settings().db_app_role
KINDS = "kind IN ('theme', 'frame', 'portfolio')"


def _tenant_columns(table: str) -> list[SchemaItem]:
    return [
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
            name=op.f(f"fk_{table}_university_id_universities"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["university_id", "student_id"],
            ["users.university_id", "users.id"],
            name=f"fk_{table}_student_id_same_university",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{table}")),
    ]


def upgrade() -> None:
    op.create_table(
        "shop_purchases",
        sa.Column("student_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("item_id", sa.String(length=64), nullable=False),
        sa.Column("price", sa.SmallInteger(), nullable=False),
        *_tenant_columns("shop_purchases"),
        sa.CheckConstraint(KINDS, name=op.f("ck_shop_purchases_kind")),
        sa.CheckConstraint("price > 0", name=op.f("ck_shop_purchases_price")),
        # One purchase of an item per student, whatever races past the code.
        sa.UniqueConstraint(
            "university_id", "student_id", "item_id", name="uq_shop_purchases_item"
        ),
        sa.UniqueConstraint(
            "university_id", "student_id", "kind", "item_id", name="uq_shop_purchases_kind_item"
        ),
    )
    op.create_index(op.f("ix_shop_purchases_university_id"), "shop_purchases", ["university_id"])
    enable_tenant_rls("shop_purchases", APP_ROLE)

    op.create_table(
        "shop_equipped",
        sa.Column("student_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("item_id", sa.String(length=64), nullable=False),
        *_tenant_columns("shop_equipped"),
        sa.CheckConstraint(KINDS, name=op.f("ck_shop_equipped_kind")),
        sa.UniqueConstraint("university_id", "student_id", "kind", name="uq_shop_equipped_kind"),
        # Only a bought item can be worn, and only as its own kind.
        sa.ForeignKeyConstraint(
            ["university_id", "student_id", "kind", "item_id"],
            [
                "shop_purchases.university_id",
                "shop_purchases.student_id",
                "shop_purchases.kind",
                "shop_purchases.item_id",
            ],
            name="fk_shop_equipped_purchase",
            ondelete="CASCADE",
        ),
    )
    op.create_index(op.f("ix_shop_equipped_university_id"), "shop_equipped", ["university_id"])
    enable_tenant_rls("shop_equipped", APP_ROLE)


def downgrade() -> None:
    disable_tenant_rls("shop_equipped", APP_ROLE)
    op.drop_table("shop_equipped")
    disable_tenant_rls("shop_purchases", APP_ROLE)
    op.drop_table("shop_purchases")
