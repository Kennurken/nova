"""The peer-help table (DF12): one row per mark "I helped this classmate in this subject".

Every foreign key carries `university_id`, so a mark can only name people and a subject
of its own university. The database refuses a mark of oneself and an unknown status.

The two time rules (one mark of a pair per 7 days, three marks of a helper per week) are
not unique keys: a sliding window cannot be one honestly. They are held by a
per-helper advisory lock in `app/api/help.py`, taken before the marks are counted, so
two parallel marks of one helper are counted one after the other.

No points are stored here or anywhere: the shop counts confirmed marks (`rules.py`).
"""

import uuid
from datetime import datetime
from typing import Final

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    Index,
    String,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TenantMixin, TimestampMixin, UuidPkMixin
from app.help.rules import NOTE_MAX, STATUSES

_STATUS_LIST: Final = ", ".join(f"'{s}'" for s in STATUSES)


def _same_university(column: str, target: str, ondelete: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint(
        ["university_id", column],
        [f"{target}.university_id", f"{target}.id"],
        name=f"fk_peer_help_{column}_same_university",
        ondelete=ondelete,
    )


class PeerHelp(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    __tablename__ = "peer_help"
    __table_args__ = (
        _same_university("helper_id", "users", "CASCADE"),
        _same_university("helped_id", "users", "CASCADE"),
        _same_university("subject_id", "subjects", "RESTRICT"),
        # Who revoked stays on record: such an account cannot be deleted under it.
        _same_university("revoked_by", "users", "RESTRICT"),
        CheckConstraint("helper_id <> helped_id", name="not_self"),
        CheckConstraint(f"status IN ({_STATUS_LIST})", name="status"),
        CheckConstraint(f"char_length(note) <= {NOTE_MAX}", name="note_length"),
        # A helper's marks by time: the pair cooldown, the weekly limit, "given".
        Index("ix_peer_help_helper_created", "helper_id", "created_at"),
        # "Received" and a group's marks (through the helped student's group).
        Index("ix_peer_help_helped_created", "helped_id", "created_at"),
    )

    helper_id: Mapped[uuid.UUID]
    helped_id: Mapped[uuid.UUID]
    subject_id: Mapped[uuid.UUID]
    note: Mapped[str] = mapped_column(String(NOTE_MAX), server_default=text("''"))
    status: Mapped[str] = mapped_column(String(16), server_default=text("'pending'"))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_by: Mapped[uuid.UUID | None]
