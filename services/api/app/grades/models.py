"""Grades (B3) and their audit log (AS3).

The scale is Ken's ruling of 2026-11-29 (variant B): 0-100 points for a class on a date,
plus the milestones of a subject in a term in their own columns: first and second
midterm (`midterm1`, `midterm2`, "рубежный контроль") and the exam.

- A class grade belongs to one lesson of the timetable on one date (`lesson_id`,
  `held_on`). The lesson fixes the term, the group and the subject.
- A milestone grade belongs to a subject in a term (`term_id`, `subject_id`, `kind`).

Every change of `grades` writes a `grade_events` row in the same transaction. Postgres
enforces it: a deferred constraint trigger rejects the commit of a grade row that has
no event of the same transaction with the same points (migration 0005). `grade_events`
is append-only for the app role, and each event carries the hash of the previous event
of its university (`app/grades/chain.py`), so a row edited or deleted by someone with
owner rights breaks the chain.
"""

import uuid
from datetime import date, datetime
from typing import Final

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    Index,
    SmallInteger,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TenantMixin, TimestampMixin, UuidPkMixin
from app.structure.models import _same_university

CLASS: Final = "class"
MILESTONE_KINDS: Final = ("midterm1", "midterm2", "exam")
GRADE_KINDS: Final = (CLASS, *MILESTONE_KINDS)
MAX_POINTS: Final = 100
REASON_MAX: Final = 500
HASH_HEX_LEN: Final = 64  # sha256

_KIND_LIST = ", ".join(f"'{k}'" for k in GRADE_KINDS)


class Grade(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    __tablename__ = "grades"
    __table_args__ = (
        UniqueConstraint("university_id", "id", name="uq_grades_tenant_id"),
        # One class grade per student, lesson and date; one milestone per student,
        # subject, term and kind.
        Index(
            "uq_grades_class",
            "university_id",
            "student_id",
            "lesson_id",
            "held_on",
            unique=True,
            postgresql_where=text("kind = 'class'"),
        ),
        Index(
            "uq_grades_milestone",
            "university_id",
            "student_id",
            "term_id",
            "subject_id",
            "kind",
            unique=True,
            postgresql_where=text("kind <> 'class'"),
        ),
        # RESTRICT everywhere: a grade is a record, deleting a person or a lesson must
        # not silently take grades with it.
        _same_university("grades", "student_id", "users", ondelete="RESTRICT"),
        _same_university("grades", "group_id", "study_groups", ondelete="RESTRICT"),
        _same_university("grades", "term_id", "terms", ondelete="RESTRICT"),
        _same_university("grades", "subject_id", "subjects", ondelete="RESTRICT"),
        _same_university("grades", "lesson_id", "lessons", ondelete="RESTRICT"),
        CheckConstraint(f"points BETWEEN 0 AND {MAX_POINTS}", name="points"),
        CheckConstraint(f"kind IN ({_KIND_LIST})", name="kind"),
        CheckConstraint(
            "(kind = 'class') = (lesson_id IS NOT NULL AND held_on IS NOT NULL)"
            " AND (kind = 'class' OR (lesson_id IS NULL AND held_on IS NULL))",
            name="class_has_lesson_and_date",
        ),
    )

    student_id: Mapped[uuid.UUID] = mapped_column(index=True)
    # The student's group when the grade was given: the scope of teachers and curators.
    group_id: Mapped[uuid.UUID] = mapped_column(index=True)
    term_id: Mapped[uuid.UUID] = mapped_column()
    subject_id: Mapped[uuid.UUID] = mapped_column()
    kind: Mapped[str] = mapped_column(String(16))
    lesson_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    held_on: Mapped[date | None] = mapped_column(Date)
    points: Mapped[int] = mapped_column(SmallInteger)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class GradeEvent(UuidPkMixin, TenantMixin, Base):
    """One change of one grade. Append-only: the app role has SELECT and INSERT only.

    `seq` numbers the events of one university without gaps; `prev_hash` is the `hash`
    of event `seq - 1` (64 zeros for the first one). What goes into the hash is listed
    in `app/grades/chain.py`.
    """

    __tablename__ = "grade_events"
    __table_args__ = (
        UniqueConstraint("university_id", "seq", name="uq_grade_events_seq"),
        _same_university("grade_events", "grade_id", "grades", ondelete="RESTRICT"),
        CheckConstraint("seq >= 1", name="seq_positive"),
        CheckConstraint(
            f"new_points BETWEEN 0 AND {MAX_POINTS}"
            f" AND (old_points IS NULL OR old_points BETWEEN 0 AND {MAX_POINTS})",
            name="points",
        ),
    )

    seq: Mapped[int] = mapped_column(BigInteger)
    grade_id: Mapped[uuid.UUID] = mapped_column(index=True)
    # Copies of the grade's key: the log stays readable on its own.
    student_id: Mapped[uuid.UUID] = mapped_column()
    group_id: Mapped[uuid.UUID] = mapped_column()
    term_id: Mapped[uuid.UUID] = mapped_column()
    subject_id: Mapped[uuid.UUID] = mapped_column()
    kind: Mapped[str] = mapped_column(String(16))
    lesson_id: Mapped[uuid.UUID | None] = mapped_column()
    held_on: Mapped[date | None] = mapped_column(Date)
    old_points: Mapped[int | None] = mapped_column(SmallInteger)
    new_points: Mapped[int] = mapped_column(SmallInteger)
    actor_id: Mapped[uuid.UUID] = mapped_column()
    actor_role: Mapped[str] = mapped_column(String(32))
    reason: Mapped[str | None] = mapped_column(String(REASON_MAX))
    ip: Mapped[str | None] = mapped_column(String(45))
    user_agent: Mapped[str | None] = mapped_column(String(300))
    # Set by the app (not the database) so the hashed value is exactly the stored one.
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Transaction that wrote the event: the grades trigger looks for an event of its own
    # transaction. Not hashed.
    tx_id: Mapped[int] = mapped_column(
        BigInteger, server_default=text("(pg_current_xact_id())::text::bigint")
    )
    prev_hash: Mapped[str] = mapped_column(String(HASH_HEX_LEN))
    hash: Mapped[str] = mapped_column(String(HASH_HEX_LEN))
