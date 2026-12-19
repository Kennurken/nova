"""University structure (B2): faculties, departments, groups, subjects, rooms, schedule.

All tables are tenant tables with RLS. Every reference between them is a composite key
`(university_id, x_id)`, so a row can never point at a row of another university, even
if a bug hands it a foreign id.

Natural keys (unique per university) make a repeated import idempotent:
faculty/department/group/subject/term `code`, building `name`, room `(building, name)`,
lesson `(term, group, subject, weekday, starts_at, week_parity)`.

A lesson belongs to a term, and the term is part of its key: next semester's timetable is
loaded next to this one instead of overwriting it. The lesson type is *not* in the key: a
group has one class of a subject in a slot, so a changed type corrects that row.
"""

import uuid
from datetime import date, datetime, time
from typing import Any, Final

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKeyConstraint,
    SmallInteger,
    String,
    Time,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, TenantMixin, TimestampMixin, UuidPkMixin

CODE_MAX: Final = 32
NAME_MAX: Final = 255
WEEK_PARITIES: Final = ("all", "odd", "even")
# Closed list. "Seminar" is not a separate value: in the credit system used by Kazakh
# universities a seminar is a practical class ("практическое (семинарское) занятие").
LESSON_TYPES: Final = ("lecture", "practice", "lab")
DEFAULT_LESSON_TYPE: Final = "lecture"


def _same_university(
    table: str, column: str, target: str, *, ondelete: str
) -> ForeignKeyConstraint:
    return ForeignKeyConstraint(
        ["university_id", column],
        [f"{target}.university_id", f"{target}.id"],
        name=f"fk_{table}_{column}_same_university",
        ondelete=ondelete,
    )


class Faculty(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    __tablename__ = "faculties"
    __table_args__ = (
        UniqueConstraint("university_id", "code", name="uq_faculties_code"),
        UniqueConstraint("university_id", "id", name="uq_faculties_tenant_id"),
    )

    code: Mapped[str] = mapped_column(String(CODE_MAX))
    name: Mapped[str] = mapped_column(String(NAME_MAX))


class Department(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    __tablename__ = "departments"
    __table_args__ = (
        UniqueConstraint("university_id", "code", name="uq_departments_code"),
        UniqueConstraint("university_id", "id", name="uq_departments_tenant_id"),
        _same_university("departments", "faculty_id", "faculties", ondelete="RESTRICT"),
    )

    code: Mapped[str] = mapped_column(String(CODE_MAX))
    name: Mapped[str] = mapped_column(String(NAME_MAX))
    faculty_id: Mapped[uuid.UUID] = mapped_column(index=True)


class FacultyStaff(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    """Which faculty a dean's office account works for: the scope of `dean_office`."""

    __tablename__ = "faculty_staff"
    __table_args__ = (
        # One faculty per account keeps the scope rule simple and explicit.
        UniqueConstraint("university_id", "user_id", name="uq_faculty_staff_user"),
        _same_university("faculty_staff", "faculty_id", "faculties", ondelete="CASCADE"),
        _same_university("faculty_staff", "user_id", "users", ondelete="CASCADE"),
    )

    faculty_id: Mapped[uuid.UUID] = mapped_column(index=True)
    user_id: Mapped[uuid.UUID] = mapped_column()


class StudyGroup(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    __tablename__ = "study_groups"
    __table_args__ = (
        UniqueConstraint("university_id", "code", name="uq_study_groups_code"),
        UniqueConstraint("university_id", "id", name="uq_study_groups_tenant_id"),
        _same_university("study_groups", "department_id", "departments", ondelete="RESTRICT"),
        _same_university("study_groups", "curator_id", "users", ondelete="RESTRICT"),
        CheckConstraint("admission_year BETWEEN 1990 AND 2100", name="admission_year"),
    )

    code: Mapped[str] = mapped_column(String(CODE_MAX))
    department_id: Mapped[uuid.UUID] = mapped_column(index=True)
    curator_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    # The year of the September the group started in; NULL: not known. See courses.py.
    admission_year: Mapped[int | None] = mapped_column(SmallInteger)


class GroupMember(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    """A student belongs to exactly one group."""

    __tablename__ = "group_members"
    __table_args__ = (
        UniqueConstraint("university_id", "student_id", name="uq_group_members_student"),
        _same_university("group_members", "group_id", "study_groups", ondelete="CASCADE"),
        _same_university("group_members", "student_id", "users", ondelete="CASCADE"),
    )

    group_id: Mapped[uuid.UUID] = mapped_column(index=True)
    student_id: Mapped[uuid.UUID] = mapped_column()


class Subject(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    __tablename__ = "subjects"
    __table_args__ = (
        UniqueConstraint("university_id", "code", name="uq_subjects_code"),
        UniqueConstraint("university_id", "id", name="uq_subjects_tenant_id"),
        _same_university("subjects", "department_id", "departments", ondelete="RESTRICT"),
    )

    code: Mapped[str] = mapped_column(String(CODE_MAX))
    name: Mapped[str] = mapped_column(String(NAME_MAX))
    department_id: Mapped[uuid.UUID] = mapped_column(index=True)


class Room(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    __tablename__ = "rooms"
    __table_args__ = (
        UniqueConstraint("university_id", "building_id", "name", name="uq_rooms_building_name"),
        UniqueConstraint("university_id", "id", name="uq_rooms_tenant_id"),
        _same_university("rooms", "building_id", "buildings", ondelete="RESTRICT"),
        CheckConstraint("capacity BETWEEN 1 AND 2000", name="capacity"),
    )

    building_id: Mapped[uuid.UUID] = mapped_column(index=True)
    name: Mapped[str] = mapped_column(String(CODE_MAX))
    # Seats. NULL: nobody measured the room yet; free-room suggestions skip it (DF10).
    capacity: Mapped[int | None] = mapped_column(SmallInteger)


class Term(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    """An academic term (semester, trimester) with its first and last day, both inclusive.

    Week 1 is the Monday-to-Sunday week that contains `starts_on`; see
    `app/structure/weeks.py`. Terms of one university may overlap (bachelor and master
    programmes often run on different calendars), so nothing here says "the current term".
    """

    __tablename__ = "terms"
    __table_args__ = (
        UniqueConstraint("university_id", "code", name="uq_terms_code"),
        UniqueConstraint("university_id", "id", name="uq_terms_tenant_id"),
        CheckConstraint("ends_on > starts_on", name="date_range"),
    )

    code: Mapped[str] = mapped_column(String(CODE_MAX))
    name: Mapped[str] = mapped_column(String(NAME_MAX))
    starts_on: Mapped[date] = mapped_column(Date)
    ends_on: Mapped[date] = mapped_column(Date)


class Lesson(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    """One weekly slot of a term's timetable: group, subject, teacher, time and room.

    No "teacher is busy" or "room is busy" constraint on purpose: one teacher in one room
    with several groups at the same time is an ordinary joint lecture.
    """

    __tablename__ = "lessons"
    __table_args__ = (
        UniqueConstraint(
            "university_id",
            "term_id",
            "group_id",
            "subject_id",
            "weekday",
            "starts_at",
            "week_parity",
            name="uq_lessons_slot",
        ),
        # Target of tenant-consistent foreign keys from grades (B3).
        UniqueConstraint("university_id", "id", name="uq_lessons_tenant_id"),
        _same_university("lessons", "term_id", "terms", ondelete="RESTRICT"),
        _same_university("lessons", "group_id", "study_groups", ondelete="CASCADE"),
        _same_university("lessons", "subject_id", "subjects", ondelete="RESTRICT"),
        _same_university("lessons", "teacher_id", "users", ondelete="RESTRICT"),
        _same_university("lessons", "room_id", "rooms", ondelete="RESTRICT"),
        CheckConstraint("weekday BETWEEN 1 AND 7", name="weekday"),
        CheckConstraint("ends_at > starts_at", name="time_range"),
        CheckConstraint("week_parity IN ('all', 'odd', 'even')", name="week_parity"),
        CheckConstraint("lesson_type IN ('lecture', 'practice', 'lab')", name="lesson_type"),
    )

    term_id: Mapped[uuid.UUID] = mapped_column(index=True)
    group_id: Mapped[uuid.UUID] = mapped_column(index=True)
    subject_id: Mapped[uuid.UUID] = mapped_column(index=True)
    teacher_id: Mapped[uuid.UUID] = mapped_column(index=True)
    # NULL: the lesson has no room (online, practice outside the campus).
    room_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    weekday: Mapped[int] = mapped_column(SmallInteger)  # ISO: 1 = Monday ... 7 = Sunday
    starts_at: Mapped[time] = mapped_column(Time)  # local time of the university
    ends_at: Mapped[time] = mapped_column(Time)
    week_parity: Mapped[str] = mapped_column(String(4), server_default=text("'all'"))
    lesson_type: Mapped[str] = mapped_column(String(16), server_default=text("'lecture'"))


class StructureImport(UuidPkMixin, TenantMixin, Base):
    """Audit of applied imports. Append-only: the app role has SELECT and INSERT only.

    Holds no file contents and no passwords: who, when, which file (name and SHA-256)
    and how many rows of each kind were created, updated or left unchanged.
    """

    __tablename__ = "structure_imports"

    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    actor_id: Mapped[uuid.UUID] = mapped_column()
    file_name: Mapped[str | None] = mapped_column(String(NAME_MAX))
    file_format: Mapped[str] = mapped_column(String(8))  # xlsx | csv
    file_sha256: Mapped[str] = mapped_column(String(64))
    # {"faculties": {"created": 1, "updated": 0, "unchanged": 2}, ...}
    counts: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))
    ip: Mapped[str | None] = mapped_column(String(45))
    user_agent: Mapped[str | None] = mapped_column(String(300))


class FloorPlan(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    """The drawn plan of one floor of one building (B6), edited in the map editor (U5).

    The shapes are one `jsonb` list (see `app/structure/floor_plans.py` for its exact
    form); they hold no personal data. `revision` grows by one on every save, and a save
    must name the revision it started from, so two admins never overwrite each other.
    """

    __tablename__ = "floor_plans"
    __table_args__ = (
        UniqueConstraint("university_id", "building_id", "floor", name="uq_floor_plans_floor"),
        _same_university("floor_plans", "building_id", "buildings", ondelete="CASCADE"),
        _same_university("floor_plans", "updated_by", "users", ondelete="RESTRICT"),
        CheckConstraint("floor BETWEEN -99 AND 999", name="floor"),
        CheckConstraint("width > 0 AND height > 0", name="size"),
        CheckConstraint("revision >= 1", name="revision"),
        CheckConstraint("jsonb_typeof(shapes) = 'array'", name="shapes_array"),
    )

    building_id: Mapped[uuid.UUID] = mapped_column()
    floor: Mapped[int] = mapped_column(SmallInteger)
    width: Mapped[int] = mapped_column()  # decimetres
    height: Mapped[int] = mapped_column()
    shapes: Mapped[list[Any]] = mapped_column(JSONB)
    revision: Mapped[int] = mapped_column()
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_by: Mapped[uuid.UUID] = mapped_column()
