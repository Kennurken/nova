"""University structure (B2): faculties, departments, groups, subjects, rooms, schedule.

All tables are tenant tables with RLS. Every reference between them is a composite key
`(university_id, x_id)`, so a row can never point at a row of another university, even
if a bug hands it a foreign id.

Natural keys (unique per university) make a repeated import idempotent:
faculty/department/group/subject `code`, building `name`, room `(building, name)`,
lesson `(group, subject, weekday, starts_at, week_parity)`.
"""

import uuid
from datetime import datetime, time
from typing import Any, Final

from sqlalchemy import (
    CheckConstraint,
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
    )

    code: Mapped[str] = mapped_column(String(CODE_MAX))
    department_id: Mapped[uuid.UUID] = mapped_column(index=True)
    curator_id: Mapped[uuid.UUID | None] = mapped_column(index=True)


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
    )

    building_id: Mapped[uuid.UUID] = mapped_column(index=True)
    name: Mapped[str] = mapped_column(String(CODE_MAX))


class Lesson(UuidPkMixin, TenantMixin, TimestampMixin, Base):
    """One weekly slot of the timetable: group, subject, teacher, time and room.

    No "teacher is busy" or "room is busy" constraint on purpose: one teacher in one room
    with several groups at the same time is an ordinary joint lecture.
    """

    __tablename__ = "lessons"
    __table_args__ = (
        UniqueConstraint(
            "university_id",
            "group_id",
            "subject_id",
            "weekday",
            "starts_at",
            "week_parity",
            name="uq_lessons_slot",
        ),
        _same_university("lessons", "group_id", "study_groups", ondelete="CASCADE"),
        _same_university("lessons", "subject_id", "subjects", ondelete="RESTRICT"),
        _same_university("lessons", "teacher_id", "users", ondelete="RESTRICT"),
        _same_university("lessons", "room_id", "rooms", ondelete="RESTRICT"),
        CheckConstraint("weekday BETWEEN 1 AND 7", name="weekday"),
        CheckConstraint("ends_at > starts_at", name="time_range"),
        CheckConstraint("week_parity IN ('all', 'odd', 'even')", name="week_parity"),
    )

    group_id: Mapped[uuid.UUID] = mapped_column(index=True)
    subject_id: Mapped[uuid.UUID] = mapped_column(index=True)
    teacher_id: Mapped[uuid.UUID] = mapped_column(index=True)
    # NULL: the lesson has no room (online, practice outside the campus).
    room_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    weekday: Mapped[int] = mapped_column(SmallInteger)  # ISO: 1 = Monday ... 7 = Sunday
    starts_at: Mapped[time] = mapped_column(Time)  # local time of the university
    ends_at: Mapped[time] = mapped_column(Time)
    week_parity: Mapped[str] = mapped_column(String(4), server_default=text("'all'"))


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
