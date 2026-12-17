"""Room booking (DF2, DF10): room capacity, the pair grid, bookings.

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-17
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.schema import SchemaItem

from app.db.tenancy import disable_tenant_rls, enable_tenant_rls
from app.settings import get_settings

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APP_ROLE = get_settings().db_app_role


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
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{table}")),
    ]


def upgrade() -> None:
    op.add_column("rooms", sa.Column("capacity", sa.SmallInteger(), nullable=True))
    op.create_check_constraint(op.f("ck_rooms_capacity"), "rooms", "capacity BETWEEN 1 AND 2000")

    op.create_table(
        "pair_slots",
        sa.Column("number", sa.SmallInteger(), nullable=False),
        sa.Column("starts_at", sa.Time(), nullable=False),
        sa.Column("ends_at", sa.Time(), nullable=False),
        *_tenant_columns("pair_slots"),
        sa.CheckConstraint("number BETWEEN 1 AND 12", name=op.f("ck_pair_slots_number")),
        sa.CheckConstraint("ends_at > starts_at", name=op.f("ck_pair_slots_time_range")),
        sa.UniqueConstraint("university_id", "number", name="uq_pair_slots_number"),
    )
    op.create_index(op.f("ix_pair_slots_university_id"), "pair_slots", ["university_id"])
    enable_tenant_rls("pair_slots", APP_ROLE)

    op.create_table(
        "room_bookings",
        sa.Column("room_id", sa.Uuid(), nullable=False),
        sa.Column("booked_by", sa.Uuid(), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("slot", sa.SmallInteger(), nullable=False),
        sa.Column("purpose", sa.String(length=120), server_default=sa.text("''"), nullable=False),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cancelled_by", sa.Uuid(), nullable=True),
        *_tenant_columns("room_bookings"),
        sa.CheckConstraint(
            "char_length(purpose) <= 120", name=op.f("ck_room_bookings_purpose_length")
        ),
        sa.ForeignKeyConstraint(
            ["university_id", "room_id"],
            ["rooms.university_id", "rooms.id"],
            name="fk_room_bookings_room_id_same_university",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["university_id", "booked_by"],
            ["users.university_id", "users.id"],
            name="fk_room_bookings_booked_by_same_university",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["university_id", "slot"],
            ["pair_slots.university_id", "pair_slots.number"],
            name="fk_room_bookings_slot_pair_slots",
            ondelete="RESTRICT",
        ),
    )
    op.create_index(op.f("ix_room_bookings_university_id"), "room_bookings", ["university_id"])
    op.create_index("ix_room_bookings_day", "room_bookings", ["university_id", "day"])
    op.create_index("ix_room_bookings_booked_by_day", "room_bookings", ["booked_by", "day"])
    # The double-booking guard (DF2): one active booking per room, date and slot.
    op.create_index(
        "uq_room_bookings_active",
        "room_bookings",
        ["university_id", "room_id", "day", "slot"],
        unique=True,
        postgresql_where=sa.text("cancelled_at IS NULL"),
    )
    enable_tenant_rls("room_bookings", APP_ROLE)


def downgrade() -> None:
    disable_tenant_rls("room_bookings", APP_ROLE)
    op.drop_table("room_bookings")
    disable_tenant_rls("pair_slots", APP_ROLE)
    op.drop_table("pair_slots")
    op.drop_constraint(op.f("ck_rooms_capacity"), "rooms", type_="check")
    op.drop_column("rooms", "capacity")
