"""Schema guarantees of B2: university structure tables.

Tenant isolation, cross-university references, grants, check constraints, natural keys.
"""

import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, time
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.structure.models import LESSON_TYPES
from tests.auth_helpers import make_user
from tests.conftest import Tenants
from tests.structure_helpers import TERM_CODE, Campus, insert, seed_campus, set_tenant

TENANT_TABLES = (
    "terms",
    "faculties",
    "departments",
    "faculty_staff",
    "study_groups",
    "group_members",
    "subjects",
    "rooms",
    "lessons",
)


@dataclass(frozen=True)
class BSide:
    """Valid rows of university B. Each cross-university insert changes one reference."""

    building: uuid.UUID
    term: uuid.UUID
    faculty: uuid.UUID
    dept: uuid.UUID
    group: uuid.UUID
    subject: uuid.UUID
    room: uuid.UUID
    teacher: uuid.UUID
    dean: uuid.UUID
    curator: uuid.UUID
    student: uuid.UUID
    spare: uuid.UUID  # a user of B with no faculty and no group


async def _insert_as(
    engine: AsyncEngine, university_id: uuid.UUID, table: str, values: dict[str, Any]
) -> uuid.UUID:
    """One statement in its own transaction, as university `university_id`."""
    async with engine.begin() as conn:
        await set_tenant(conn, university_id)
        return await insert(conn, table, **values)


def _lesson_row(
    term: uuid.UUID,
    group: uuid.UUID,
    subject: uuid.UUID,
    teacher: uuid.UUID,
    room: uuid.UUID | None,
    **extra: Any,
) -> dict[str, Any]:
    return {
        "term_id": term,
        "group_id": group,
        "subject_id": subject,
        "teacher_id": teacher,
        "room_id": room,
        "weekday": 1,
        "starts_at": time(9),
        "ends_at": time(10, 30),
        **extra,
    }


@pytest.fixture
async def campus(app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants) -> Campus:
    return await seed_campus(app_engine, owner_engine, tenants.a, tenants.building_a)


@pytest.fixture
async def b_side(app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants) -> BSide:
    """A minimal valid structure in university B. Its codes differ from A's on purpose."""
    dean = await make_user(app_engine, owner_engine, tenants.b, "dean_office")
    curator = await make_user(app_engine, owner_engine, tenants.b, "curator")
    teacher = await make_user(app_engine, owner_engine, tenants.b, "teacher")
    student = await make_user(app_engine, owner_engine, tenants.b, "student")
    spare = await make_user(app_engine, owner_engine, tenants.b, "student")
    async with app_engine.begin() as conn:
        await set_tenant(conn, tenants.b)
        term = await insert(
            conn,
            "terms",
            code="2026-AUTUMN",
            name="Autumn 2026",
            starts_on=date(2026, 9, 7),
            ends_on=date(2026, 12, 27),
        )
        faculty = await insert(conn, "faculties", code="LAW", name="Law")
        dept = await insert(
            conn, "departments", code="LEG", name="Legal Studies", faculty_id=faculty
        )
        await insert(conn, "faculty_staff", faculty_id=faculty, user_id=dean.id)
        group = await insert(
            conn, "study_groups", code="LG-21", department_id=dept, curator_id=curator.id
        )
        await insert(conn, "group_members", group_id=group, student_id=student.id)
        subject = await insert(conn, "subjects", code="LAW1", name="Civil Law", department_id=dept)
        room = await insert(conn, "rooms", building_id=tenants.building_b, name="201")
    return BSide(
        building=tenants.building_b,
        term=term,
        faculty=faculty,
        dept=dept,
        group=group,
        subject=subject,
        room=room,
        teacher=teacher.id,
        dean=dean.id,
        curator=curator.id,
        student=student.id,
        spare=spare.id,
    )


# A row of university B that points at one row of university A, for every foreign key.
CrossRef = Callable[[Campus, BSide], dict[str, Any]]
CROSS_REFERENCES: list[tuple[str, str, CrossRef]] = [
    (
        "departments",
        "fk_departments_faculty_id_same_university",
        lambda a, b: {"code": "X1", "name": "Cross", "faculty_id": a.faculty_a},
    ),
    (
        "faculty_staff",
        "fk_faculty_staff_faculty_id_same_university",
        lambda a, b: {"faculty_id": a.faculty_a, "user_id": b.spare},
    ),
    (
        "faculty_staff",
        "fk_faculty_staff_user_id_same_university",
        lambda a, b: {"faculty_id": b.faculty, "user_id": a.dean_a.id},
    ),
    (
        "study_groups",
        "fk_study_groups_department_id_same_university",
        lambda a, b: {"code": "X1", "department_id": a.dept_a, "curator_id": b.curator},
    ),
    (
        "study_groups",
        "fk_study_groups_curator_id_same_university",
        lambda a, b: {"code": "X1", "department_id": b.dept, "curator_id": a.curator_a.id},
    ),
    (
        "group_members",
        "fk_group_members_group_id_same_university",
        lambda a, b: {"group_id": a.group_a1, "student_id": b.spare},
    ),
    (
        "group_members",
        "fk_group_members_student_id_same_university",
        lambda a, b: {"group_id": b.group, "student_id": a.student_a1.id},
    ),
    (
        "subjects",
        "fk_subjects_department_id_same_university",
        lambda a, b: {"code": "X1", "name": "Cross", "department_id": a.dept_a},
    ),
    (
        "rooms",
        "fk_rooms_building_id_same_university",
        lambda a, b: {"name": "X1", "building_id": a.building},
    ),
    (
        "lessons",
        "fk_lessons_group_id_same_university",
        lambda a, b: _lesson_row(b.term, a.group_a1, b.subject, b.teacher, b.room),
    ),
    (
        "lessons",
        "fk_lessons_subject_id_same_university",
        lambda a, b: _lesson_row(b.term, b.group, a.subj_prog, b.teacher, b.room),
    ),
    (
        "lessons",
        "fk_lessons_teacher_id_same_university",
        lambda a, b: _lesson_row(b.term, b.group, b.subject, a.teacher_x.id, b.room),
    ),
    (
        "lessons",
        "fk_lessons_room_id_same_university",
        lambda a, b: _lesson_row(b.term, b.group, b.subject, b.teacher, a.room_101),
    ),
    (
        "lessons",
        "fk_lessons_term_id_same_university",
        lambda a, b: _lesson_row(a.term, b.group, b.subject, b.teacher, b.room),
    ),
]


@pytest.mark.parametrize(
    ("table", "constraint", "make_row"),
    CROSS_REFERENCES,
    ids=[constraint for _, constraint, _ in CROSS_REFERENCES],
)
async def test_cross_university_reference_is_rejected(
    app_engine: AsyncEngine,
    campus: Campus,
    b_side: BSide,
    tenants: Tenants,
    table: str,
    constraint: str,
    make_row: CrossRef,
) -> None:
    with pytest.raises(DBAPIError, match=constraint):
        await _insert_as(app_engine, tenants.b, table, make_row(campus, b_side))


# Natural keys: the same key is rejected inside university A and accepted in university B.
_TERM_ROW: dict[str, Any] = {
    "code": TERM_CODE,
    "name": "Dup",
    "starts_on": date(2027, 2, 1),
    "ends_on": date(2027, 5, 30),
}

NATURAL_KEYS: list[tuple[str, str, CrossRef, CrossRef]] = [
    ("terms", "uq_terms_code", lambda a, b: dict(_TERM_ROW), lambda a, b: dict(_TERM_ROW)),
    (
        "faculties",
        "uq_faculties_code",
        lambda a, b: {"code": "FIT", "name": "Dup"},
        lambda a, b: {"code": "FIT", "name": "Dup"},
    ),
    (
        "departments",
        "uq_departments_code",
        lambda a, b: {"code": "CS", "name": "Dup", "faculty_id": a.faculty_a},
        lambda a, b: {"code": "CS", "name": "Dup", "faculty_id": b.faculty},
    ),
    (
        "study_groups",
        "uq_study_groups_code",
        lambda a, b: {"code": "CS-21", "department_id": a.dept_a},
        lambda a, b: {"code": "CS-21", "department_id": b.dept},
    ),
    (
        "subjects",
        "uq_subjects_code",
        lambda a, b: {"code": "PROG", "name": "Dup", "department_id": a.dept_a},
        lambda a, b: {"code": "PROG", "name": "Dup", "department_id": b.dept},
    ),
    (
        "rooms",
        "uq_rooms_building_name",
        lambda a, b: {"building_id": a.building, "name": "101"},
        lambda a, b: {"building_id": b.building, "name": "101"},
    ),
    (
        "lessons",
        "uq_lessons_slot",
        lambda a, b: _lesson_row(a.term, a.group_a1, a.subj_prog, a.teacher_x.id, a.room_101),
        lambda a, b: _lesson_row(b.term, b.group, b.subject, b.teacher, b.room),
    ),
]


@pytest.mark.parametrize(
    ("table", "constraint", "a_row", "b_row"),
    NATURAL_KEYS,
    ids=[table for table, _, _, _ in NATURAL_KEYS],
)
async def test_natural_key_is_unique_per_university(
    app_engine: AsyncEngine,
    campus: Campus,
    b_side: BSide,
    tenants: Tenants,
    table: str,
    constraint: str,
    a_row: CrossRef,
    b_row: CrossRef,
) -> None:
    with pytest.raises(DBAPIError, match=constraint):
        await _insert_as(app_engine, tenants.a, table, a_row(campus, b_side))
    await _insert_as(app_engine, tenants.b, table, b_row(campus, b_side))


async def test_lesson_week_parity_is_part_of_the_natural_key(
    app_engine: AsyncEngine, campus: Campus, tenants: Tenants
) -> None:
    await _insert_as(
        app_engine,
        tenants.a,
        "lessons",
        _lesson_row(
            campus.term,
            campus.group_a1,
            campus.subj_prog,
            campus.teacher_x.id,
            campus.room_101,
            week_parity="odd",
        ),
    )


async def test_lesson_term_is_part_of_the_natural_key(
    app_engine: AsyncEngine, campus: Campus, tenants: Tenants
) -> None:
    """The same slot in another term is another lesson: terms do not overwrite each other."""
    spring = await _insert_as(
        app_engine,
        tenants.a,
        "terms",
        {
            "code": "2027-SPRING",
            "name": "Spring 2027",
            "starts_on": date(2027, 2, 1),
            "ends_on": date(2027, 5, 30),
        },
    )
    row = _lesson_row(spring, campus.group_a1, campus.subj_prog, campus.teacher_x.id, None)
    await _insert_as(app_engine, tenants.a, "lessons", row)
    with pytest.raises(DBAPIError, match="uq_lessons_slot"):
        await _insert_as(app_engine, tenants.a, "lessons", row)


async def test_lesson_type_is_not_part_of_the_natural_key(
    app_engine: AsyncEngine, campus: Campus, tenants: Tenants
) -> None:
    """A lecture and a practice of one subject in one slot of one group is a mistake."""
    row = _lesson_row(
        campus.term,
        campus.group_a1,
        campus.subj_prog,
        campus.teacher_x.id,
        campus.room_101,
        lesson_type="practice",
    )
    with pytest.raises(DBAPIError, match="uq_lessons_slot"):
        await _insert_as(app_engine, tenants.a, "lessons", row)


async def test_term_with_lessons_cannot_be_deleted(
    app_engine: AsyncEngine, campus: Campus, tenants: Tenants
) -> None:
    async with app_engine.begin() as conn:
        await set_tenant(conn, tenants.a)
        with pytest.raises(DBAPIError, match="fk_lessons_term_id_same_university"):
            await conn.execute(text("DELETE FROM terms WHERE id = :id"), {"id": campus.term})


@pytest.mark.parametrize(
    ("starts_on", "ends_on"),
    [(date(2027, 2, 1), date(2027, 2, 1)), (date(2027, 2, 1), date(2027, 1, 31))],
    ids=["one-day", "ends-before-start"],
)
async def test_term_must_end_after_it_starts(
    app_engine: AsyncEngine, tenants: Tenants, starts_on: date, ends_on: date
) -> None:
    row = {"code": "BAD", "name": "Bad", "starts_on": starts_on, "ends_on": ends_on}
    with pytest.raises(DBAPIError, match="ck_terms_date_range"):
        await _insert_as(app_engine, tenants.a, "terms", row)


async def test_student_belongs_to_one_group(
    app_engine: AsyncEngine, campus: Campus, tenants: Tenants
) -> None:
    with pytest.raises(DBAPIError, match="uq_group_members_student"):
        await _insert_as(
            app_engine,
            tenants.a,
            "group_members",
            {"group_id": campus.group_a2, "student_id": campus.student_a1.id},
        )


async def test_structure_imports_is_append_only(
    app_engine: AsyncEngine, campus: Campus, tenants: Tenants
) -> None:
    await _insert_as(
        app_engine,
        tenants.a,
        "structure_imports",
        {"actor_id": campus.admin.id, "file_format": "csv", "file_sha256": "0" * 64},
    )
    async with app_engine.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT privilege_type FROM information_schema.role_table_grants"
                " WHERE table_name = 'structure_imports' AND grantee = current_user"
            )
        )
        assert {r[0] for r in rows} == {"SELECT", "INSERT"}
    for statement in (
        "UPDATE structure_imports SET file_format = 'xlsx'",
        "DELETE FROM structure_imports",
        "TRUNCATE structure_imports",
    ):
        async with app_engine.connect() as conn:
            with pytest.raises(DBAPIError, match="permission denied"):
                await conn.execute(text(statement))


@pytest.mark.parametrize("table", TENANT_TABLES)
async def test_tenant_tables_grant_full_crud_to_app_role(
    app_engine: AsyncEngine, table: str
) -> None:
    async with app_engine.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT privilege_type FROM information_schema.role_table_grants"
                " WHERE table_name = :t AND grantee = current_user"
            ),
            {"t": table},
        )
        assert {r[0] for r in rows} == {"SELECT", "INSERT", "UPDATE", "DELETE"}


@pytest.mark.parametrize(
    ("extra", "constraint"),
    [
        ({"weekday": 0}, "ck_lessons_weekday"),
        ({"weekday": 8}, "ck_lessons_weekday"),
        ({"ends_at": time(9)}, "ck_lessons_time_range"),
        ({"ends_at": time(8)}, "ck_lessons_time_range"),
        ({"week_parity": "x"}, "ck_lessons_week_parity"),
        ({"lesson_type": "seminar"}, "ck_lessons_lesson_type"),
        ({"lesson_type": ""}, "ck_lessons_lesson_type"),
    ],
    ids=[
        "weekday-0",
        "weekday-8",
        "ends-equal-start",
        "ends-before-start",
        "parity-x",
        "type-unknown",
        "type-empty",
    ],
)
async def test_lesson_check_constraints(
    app_engine: AsyncEngine,
    campus: Campus,
    tenants: Tenants,
    extra: dict[str, Any],
    constraint: str,
) -> None:
    row = _lesson_row(
        campus.term, campus.group_a2, campus.subj_prog, campus.teacher_y.id, None, **extra
    )
    with pytest.raises(DBAPIError, match=constraint):
        await _insert_as(app_engine, tenants.a, "lessons", row)


async def test_lesson_defaults_to_every_week_and_lecture(
    app_engine: AsyncEngine, campus: Campus, tenants: Tenants
) -> None:
    lesson = await _insert_as(
        app_engine,
        tenants.a,
        "lessons",
        _lesson_row(campus.term, campus.group_a2, campus.subj_prog, campus.teacher_y.id, None),
    )
    async with app_engine.begin() as conn:
        await set_tenant(conn, tenants.a)
        row = await conn.execute(
            text("SELECT week_parity, lesson_type FROM lessons WHERE id = :id"), {"id": lesson}
        )
        assert tuple(row.one()) == ("all", "lecture")


@pytest.mark.parametrize("lesson_type", LESSON_TYPES)
async def test_every_lesson_type_is_accepted(
    app_engine: AsyncEngine, campus: Campus, tenants: Tenants, lesson_type: str
) -> None:
    row = _lesson_row(
        campus.term,
        campus.group_a2,
        campus.subj_prog,
        campus.teacher_y.id,
        None,
        lesson_type=lesson_type,
    )
    await _insert_as(app_engine, tenants.a, "lessons", row)


@pytest.mark.parametrize("table", TENANT_TABLES)
async def test_tenant_rows_are_invisible_to_other_university_and_without_tenant(
    app_engine: AsyncEngine, campus: Campus, tenants: Tenants, table: str
) -> None:
    async with app_engine.begin() as conn:
        await set_tenant(conn, tenants.a)
        assert (await conn.execute(text(f"SELECT count(*) FROM {table}"))).scalar_one() > 0
    async with app_engine.begin() as conn:
        await set_tenant(conn, tenants.b)
        assert (await conn.execute(text(f"SELECT count(*) FROM {table}"))).scalar_one() == 0
    async with app_engine.connect() as conn:
        assert (await conn.execute(text(f"SELECT count(*) FROM {table}"))).scalar_one() == 0
