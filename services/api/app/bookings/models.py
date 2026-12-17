"""Room booking tables (DF2): the university's pair grid and the bookings themselves.

A booking takes one room for one pair slot on one date. A longer meeting is several
bookings, one per slot. Two active bookings of one room, date and slot are refused by
the partial unique index `uq_room_bookings_active`, so no race between two requests can
double-book a room: the second insert fails in the database, whatever the code did.

A cancelled booking keeps its row (`cancelled_at`) for the audit trail and frees the slot.
"""

import uuid
from datetime import date, datetime, time
from typing import Final

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKeyConstraint,
    Index,
    SmallInteger,
    String,
    Time,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TenantMixin, TimestampMixin, UuidPkMixin

PURPOSE_MAX: Final = 120
SLOTS_MAX: Final = 12  # pairs in one day


class PairSlot(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    """One pair of the university's daily grid: number 1 starts the day."""

    __tablename__ = "pair_slots"
    __table_args__ = (
        UniqueConstraint("university_id", "number", name="uq_pair_slots_number"),
        CheckConstraint(f"number BETWEEN 1 AND {SLOTS_MAX}", name="number"),
        CheckConstraint("ends_at > starts_at", name="time_range"),
    )

    number: Mapped[int] = mapped_column(SmallInteger)
    starts_at: Mapped[time] = mapped_column(Time)  # local time of the university
    ends_at: Mapped[time] = mapped_column(Time)


class RoomBooking(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    __tablename__ = "room_bookings"
    __table_args__ = (
        ForeignKeyConstraint(
            ["university_id", "room_id"],
            ["rooms.university_id", "rooms.id"],
            name="fk_room_bookings_room_id_same_university",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["university_id", "booked_by"],
            ["users.university_id", "users.id"],
            name="fk_room_bookings_booked_by_same_university",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["university_id", "slot"],
            ["pair_slots.university_id", "pair_slots.number"],
            name="fk_room_bookings_slot_pair_slots",
            ondelete="RESTRICT",
        ),
        CheckConstraint(f"char_length(purpose) <= {PURPOSE_MAX}", name="purpose_length"),
        Index(
            "uq_room_bookings_active",
            "university_id",
            "room_id",
            "day",
            "slot",
            unique=True,
            postgresql_where=text("cancelled_at IS NULL"),
        ),
        Index("ix_room_bookings_booked_by_day", "booked_by", "day"),
        Index("ix_room_bookings_day", "university_id", "day"),
    )

    room_id: Mapped[uuid.UUID]
    booked_by: Mapped[uuid.UUID]
    day: Mapped[date] = mapped_column(Date)
    slot: Mapped[int] = mapped_column(SmallInteger)
    purpose: Mapped[str] = mapped_column(String(PURPOSE_MAX), server_default=text("''"))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_by: Mapped[uuid.UUID | None]
