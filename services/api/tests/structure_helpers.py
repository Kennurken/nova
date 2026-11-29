"""A small fictional university for the structure tests (B2, AS2).

Two faculties so "inside one university, but not yours" can be tested:

    FIT (faculty_a)                         FEB (faculty_b)
      dept CS (dept_a)                        dept ECON (dept_b)
        group CS-21 (group_a1)                  group EC-21 (group_b1)
          curator: curator_a                      curator: curator_b
          students: student_a1, student_a1b       students: student_b1
        group CS-22 (group_a2)
          curator: none
          students: student_a2

    terms: 2026-FALL   Tue 2026-09-01 .. Sun 2027-01-17 (term), holds every lesson below
           2027-SPRING Mon 2027-02-01 .. Sun 2027-05-30 (term_spring), no lessons

    lessons: CS-21 PROG by teacher_x (lesson_a1_prog)   Mon 09:00-10:30, room 101, lecture
             CS-21 MATH by teacher_y (lesson_a1_math)   Tue 09:00-10:30, no room,  practice
             CS-22 MATH by teacher_y (lesson_a2_math)   Wed 09:00-10:30, room 101, lab
             EC-21 ECON by teacher_z (lesson_b1_econ)   Mon 09:00-10:30, room 101, lecture

All names are invented. Staff accounts have TOTP (required for teacher and above), so
`sign_in` from `tests.auth_helpers` works for every account here.
"""

import uuid
from dataclasses import dataclass
from datetime import date
from typing import Any, Final

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from tests.auth_helpers import Account, make_user

TERM_CODE: Final = "2026-FALL"
TERM_STARTS_ON: Final = date(2026, 9, 1)  # a Tuesday: week 1 is short
TERM_ENDS_ON: Final = date(2027, 1, 17)  # a Sunday, across the year boundary
SPRING_CODE: Final = "2027-SPRING"
SPRING_STARTS_ON: Final = date(2027, 2, 1)  # a Monday
SPRING_ENDS_ON: Final = date(2027, 5, 30)  # a Sunday


@dataclass(frozen=True)
class Campus:
    university_id: uuid.UUID
    slug: str
    building: uuid.UUID
    room_101: uuid.UUID
    term: uuid.UUID
    term_spring: uuid.UUID
    faculty_a: uuid.UUID
    faculty_b: uuid.UUID
    dept_a: uuid.UUID
    dept_b: uuid.UUID
    group_a1: uuid.UUID
    group_a2: uuid.UUID
    group_b1: uuid.UUID
    subj_prog: uuid.UUID
    subj_math: uuid.UUID
    subj_econ: uuid.UUID
    lesson_a1_prog: uuid.UUID
    lesson_a1_math: uuid.UUID
    lesson_a2_math: uuid.UUID
    lesson_b1_econ: uuid.UUID
    admin: Account
    rector: Account
    dean_a: Account
    dean_b: Account
    curator_a: Account
    curator_b: Account
    teacher_x: Account
    teacher_y: Account
    teacher_z: Account
    student_a1: Account
    student_a1b: Account
    student_a2: Account
    student_b1: Account


async def insert(conn: AsyncConnection, table: str, **values: Any) -> uuid.UUID:
    """Insert one row into a tenant table (the tenant is already set on `conn`)."""
    columns = ", ".join(values)
    params = ", ".join(f":{name}" for name in values)
    row = await conn.execute(
        text(f"INSERT INTO {table} ({columns}) VALUES ({params}) RETURNING id"), values
    )
    return uuid.UUID(str(row.scalar_one()))


async def set_tenant(conn: AsyncConnection, university_id: uuid.UUID) -> None:
    await conn.execute(
        text("SELECT set_config('app.university_id', :u, true)"), {"u": str(university_id)}
    )


async def seed_campus(
    app_engine: AsyncEngine,
    owner_engine: AsyncEngine,
    university_id: uuid.UUID,
    building_id: uuid.UUID,
) -> Campus:
    """Fill one university (from the `tenants` fixture) through the app role under RLS."""
    people: dict[str, Account] = {}
    for name, role in (
        ("admin", "university_admin"),
        ("rector", "rectorate"),
        ("dean_a", "dean_office"),
        ("dean_b", "dean_office"),
        ("curator_a", "curator"),
        ("curator_b", "curator"),
        ("teacher_x", "teacher"),
        ("teacher_y", "teacher"),
        ("teacher_z", "teacher"),
        ("student_a1", "student"),
        ("student_a1b", "student"),
        ("student_a2", "student"),
        ("student_b1", "student"),
    ):
        people[name] = await make_user(
            app_engine, owner_engine, university_id, role, with_totp=role != "student"
        )

    async with app_engine.begin() as conn:
        await set_tenant(conn, university_id)
        for index, (name, account) in enumerate(people.items()):
            await conn.execute(
                text("UPDATE users SET full_name = :n WHERE id = :id"),
                {"n": f"Person {index:02d} {name}", "id": account.id},
            )
        room_101 = await insert(conn, "rooms", building_id=building_id, name="101")
        faculty_a = await insert(conn, "faculties", code="FIT", name="Information Technology")
        faculty_b = await insert(conn, "faculties", code="FEB", name="Economics and Business")
        dept_a = await insert(
            conn, "departments", code="CS", name="Computer Science", faculty_id=faculty_a
        )
        dept_b = await insert(
            conn, "departments", code="ECON", name="Economics", faculty_id=faculty_b
        )
        await insert(conn, "faculty_staff", faculty_id=faculty_a, user_id=people["dean_a"].id)
        await insert(conn, "faculty_staff", faculty_id=faculty_b, user_id=people["dean_b"].id)
        group_a1 = await insert(
            conn,
            "study_groups",
            code="CS-21",
            department_id=dept_a,
            curator_id=people["curator_a"].id,
        )
        group_a2 = await insert(conn, "study_groups", code="CS-22", department_id=dept_a)
        group_b1 = await insert(
            conn,
            "study_groups",
            code="EC-21",
            department_id=dept_b,
            curator_id=people["curator_b"].id,
        )
        for student, group in (
            ("student_a1", group_a1),
            ("student_a1b", group_a1),
            ("student_a2", group_a2),
            ("student_b1", group_b1),
        ):
            await insert(conn, "group_members", group_id=group, student_id=people[student].id)
        subj_prog = await insert(
            conn, "subjects", code="PROG", name="Programming", department_id=dept_a
        )
        subj_math = await insert(
            conn, "subjects", code="MATH", name="Mathematics", department_id=dept_a
        )
        subj_econ = await insert(
            conn, "subjects", code="ECON1", name="Economics I", department_id=dept_b
        )
        term = await insert(
            conn,
            "terms",
            code=TERM_CODE,
            name="Fall 2026",
            starts_on=TERM_STARTS_ON,
            ends_on=TERM_ENDS_ON,
        )
        term_spring = await insert(
            conn,
            "terms",
            code=SPRING_CODE,
            name="Spring 2027",
            starts_on=SPRING_STARTS_ON,
            ends_on=SPRING_ENDS_ON,
        )
        lessons: dict[str, uuid.UUID] = {}
        for key, group, subject, teacher, weekday, room, lesson_type in (
            ("a1_prog", group_a1, subj_prog, "teacher_x", 1, room_101, "lecture"),
            ("a1_math", group_a1, subj_math, "teacher_y", 2, None, "practice"),
            ("a2_math", group_a2, subj_math, "teacher_y", 3, room_101, "lab"),
            ("b1_econ", group_b1, subj_econ, "teacher_z", 1, room_101, "lecture"),
        ):
            row = await conn.execute(
                text(
                    "INSERT INTO lessons (term_id, group_id, subject_id, teacher_id, room_id,"
                    " weekday, starts_at, ends_at, lesson_type)"
                    " VALUES (:term, :g, :s, :t, :r, :w, '09:00', '10:30', :type) RETURNING id"
                ),
                {
                    "term": term,
                    "g": group,
                    "s": subject,
                    "t": people[teacher].id,
                    "r": room,
                    "w": weekday,
                    "type": lesson_type,
                },
            )
            lessons[key] = uuid.UUID(str(row.scalar_one()))

    slug = people["admin"].university_slug
    assert slug is not None
    return Campus(
        university_id=university_id,
        slug=slug,
        building=building_id,
        room_101=room_101,
        term=term,
        term_spring=term_spring,
        faculty_a=faculty_a,
        faculty_b=faculty_b,
        dept_a=dept_a,
        dept_b=dept_b,
        group_a1=group_a1,
        group_a2=group_a2,
        group_b1=group_b1,
        subj_prog=subj_prog,
        subj_math=subj_math,
        subj_econ=subj_econ,
        lesson_a1_prog=lessons["a1_prog"],
        lesson_a1_math=lessons["a1_math"],
        lesson_a2_math=lessons["a2_math"],
        lesson_b1_econ=lessons["b1_econ"],
        **people,
    )
