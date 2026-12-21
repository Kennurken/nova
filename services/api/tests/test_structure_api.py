"""Structure endpoints (B2, AS2): who sees and changes what, against real Postgres.

Two universities with the same fictional campus (same codes on purpose) prove tenant
isolation. Inside one university the expectation table `EXPECTED` is derived by hand from
`app/structure/scope.py` and the campus diagram in `tests/structure_helpers.py`.

The read-only checks share one module-wide world (people sign in once). Tests that
change data get their own fresh world, so nothing leaks between tests.
"""

import uuid
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime, time
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.main import create_app
from app.security import ratelimit
from app.structure.courses import course_on
from tests.auth_helpers import Account, bearer, client_for, make_platform_admin, sign_in
from tests.conftest import Tenants, insert_building
from tests.structure_helpers import Campus, insert, seed_campus, set_tenant

Headers = dict[str, str]
Json = Any

# --- world ----------------------------------------------------------------------------


@dataclass
class World:
    a: Campus
    b: Campus | None
    names: dict[uuid.UUID, str | None]
    platform: Account | None = None
    tokens: dict[uuid.UUID, dict[str, Any]] = field(default_factory=dict)

    async def h(self, client: httpx.AsyncClient, account: Account) -> Headers:
        """Authorization header; each account signs in once (TOTP codes are single use)."""
        if account.id not in self.tokens:
            self.tokens[account.id] = await sign_in(client, account)
        return bearer(self.tokens[account.id])


async def load_names(engine: AsyncEngine, campus: Campus) -> dict[uuid.UUID, str | None]:
    async with engine.begin() as conn:
        await set_tenant(conn, campus.university_id)
        rows = await conn.execute(text("SELECT id, full_name FROM users"))
        return {r.id: r.full_name for r in rows}


async def make_world(
    app_engine: AsyncEngine, owner_engine: AsyncEngine, *, second: bool, platform: bool = False
) -> World:
    ids: list[uuid.UUID] = []
    async with owner_engine.begin() as conn:
        for label in ("a", "b"):
            row = await conn.execute(
                text("INSERT INTO universities (slug, name) VALUES (:s, :n) RETURNING id"),
                {"s": f"test-{label}-{uuid.uuid4().hex[:8]}", "n": f"Test University {label}"},
            )
            ids.append(uuid.UUID(str(row.scalar_one())))
    tenants = Tenants(
        a=ids[0],
        b=ids[1],
        building_a=await insert_building(app_engine, ids[0], "Main A"),
        building_b=await insert_building(app_engine, ids[1], "Main B"),
    )
    a = await seed_campus(app_engine, owner_engine, tenants.a, tenants.building_a)
    b = (
        await seed_campus(app_engine, owner_engine, tenants.b, tenants.building_b)
        if second
        else None
    )
    names = await load_names(app_engine, a)
    if b is not None:
        names |= await load_names(app_engine, b)
    return World(
        a=a,
        b=b,
        names=names,
        platform=await make_platform_admin(app_engine) if platform else None,
    )


@pytest.fixture(scope="module")
async def world(app_engine: AsyncEngine, owner_engine: AsyncEngine) -> World:
    """Two universities with the same campus; for tests that only read."""
    return await make_world(app_engine, owner_engine, second=True, platform=True)


@pytest.fixture
async def fresh(app_engine: AsyncEngine, owner_engine: AsyncEngine) -> World:
    """One university of its own; for tests that change data."""
    return await make_world(app_engine, owner_engine, second=False)


@pytest.fixture
async def app(database: object, reset_app_singletons: None) -> AsyncIterator[FastAPI]:
    await ratelimit.get_redis().flushdb()
    yield create_app()
    await ratelimit.get_redis().flushdb()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async for c in client_for(app):
        yield c


def second(world: World) -> Campus:
    assert world.b is not None
    return world.b


# --- the routes under test ------------------------------------------------------------

Route = tuple[str, str, Json]

ROUTES: dict[str, Callable[[Campus], Route]] = {
    "terms": lambda c: ("GET", "/structure/terms", None),
    "term": lambda c: ("GET", f"/structure/terms/{c.term}", None),
    "faculties": lambda c: ("GET", "/structure/faculties", None),
    "departments": lambda c: ("GET", "/structure/departments", None),
    "buildings": lambda c: ("GET", "/structure/buildings", None),
    "rooms": lambda c: ("GET", "/structure/rooms", None),
    "groups": lambda c: ("GET", "/structure/groups", None),
    "group": lambda c: ("GET", f"/structure/groups/{c.group_a1}", None),
    "members": lambda c: ("GET", f"/structure/groups/{c.group_a1}/members", None),
    "subjects": lambda c: ("GET", "/structure/subjects", None),
    "subject": lambda c: ("GET", f"/structure/subjects/{c.subj_prog}", None),
    "lessons": lambda c: ("GET", "/structure/lessons", None),
    "lesson": lambda c: ("GET", f"/structure/lessons/{c.lesson_a1_prog}", None),
    "set_curator": lambda c: (
        "PUT",
        f"/structure/groups/{c.group_a1}/curator",
        {"curator_id": None},
    ),
    "delete_lesson": lambda c: ("DELETE", f"/structure/lessons/{c.lesson_a1_prog}", None),
}
BY_ID = ("term", "group", "members", "subject", "lesson", "set_curator", "delete_lesson")
LISTS = ("terms", "faculties", "departments", "buildings", "rooms", "groups", "subjects", "lessons")


async def call(
    client: httpx.AsyncClient, route: Route, headers: Headers | None = None
) -> httpx.Response:
    method, path, body = route
    return await client.request(method, path, headers=headers, json=body)


async def get(client: httpx.AsyncClient, headers: Headers, path: str) -> httpx.Response:
    return await client.get(path, headers=headers)


# --- 1, 2: no token, platform admin ---------------------------------------------------


@pytest.mark.parametrize("label", ROUTES)
async def test_no_token_is_unauthenticated(
    client: httpx.AsyncClient, world: World, label: str
) -> None:
    response = await call(client, ROUTES[label](world.a))
    assert response.status_code == 401
    assert response.json()["code"] == "unauthenticated"


@pytest.mark.parametrize("label", ROUTES)
async def test_platform_admin_is_forbidden(
    client: httpx.AsyncClient, world: World, label: str
) -> None:
    assert world.platform is not None
    headers = await world.h(client, world.platform)
    response = await call(client, ROUTES[label](world.a), headers)
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden"


# --- 3: another university ------------------------------------------------------------


@pytest.mark.parametrize("label", BY_ID)
@pytest.mark.parametrize("who", ["admin", "rector", "student_b1"])
async def test_foreign_university_by_id_is_not_found(
    client: httpx.AsyncClient, world: World, label: str, who: str
) -> None:
    """Ids of university A answer 404 for people of B, whatever their role.

    A role that may not use the endpoint at all gets 403 first; it is still not a leak.
    """
    headers = await world.h(client, getattr(second(world), who))
    response = await call(client, ROUTES[label](world.a), headers)
    admin_only = {"set_curator": {"student_b1"}, "delete_lesson": {"student_b1", "rector"}}
    if who in admin_only.get(label, set()):
        assert response.status_code == 403
    else:
        assert response.status_code == 404
        assert response.json()["code"] == "not_found"


async def test_foreign_university_rows_stay_untouched(
    client: httpx.AsyncClient, world: World
) -> None:
    b = second(world)
    headers_b = await world.h(client, b.admin)
    for route in (ROUTES["delete_lesson"](world.a), ROUTES["set_curator"](world.a)):
        assert (await call(client, route, headers_b)).status_code == 404
    headers_a = await world.h(client, world.a.admin)
    lesson = await get(client, headers_a, f"/structure/lessons/{world.a.lesson_a1_prog}")
    assert lesson.status_code == 200
    group = await get(client, headers_a, f"/structure/groups/{world.a.group_a1}")
    assert group.json()["curator"]["id"] == str(world.a.curator_a.id)


async def test_foreign_curator_id_is_unknown(client: httpx.AsyncClient, world: World) -> None:
    b = second(world)
    response = await client.put(
        f"/structure/groups/{b.group_a1}/curator",
        json={"curator_id": str(world.a.curator_a.id)},
        headers=await world.h(client, b.admin),
    )
    assert response.status_code == 422
    assert response.json()["code"] == "unknown_curator"


async def test_lists_never_contain_rows_of_another_university(
    client: httpx.AsyncClient, world: World
) -> None:
    b = second(world)
    headers_a = await world.h(client, world.a.admin)
    headers_b = await world.h(client, b.admin)
    foreign: set[str] = set()
    for label in LISTS:
        _, path, _ = ROUTES[label](world.a)
        foreign |= {row["id"] for row in (await get(client, headers_a, path)).json()}
    foreign |= {
        m["id"]
        for m in (
            await get(client, headers_a, f"/structure/groups/{world.a.group_a1}/members")
        ).json()
    }
    assert len(foreign) == 20  # 2 terms, 2 faculties, 2 departments, ... and 2 members
    for label in LISTS:
        _, path, _ = ROUTES[label](b)
        rows = (await get(client, headers_b, path)).json()
        assert rows, label
        assert foreign.isdisjoint(row["id"] for row in rows), label
    # Filters with ids of the other university find nothing.
    a = world.a
    for path in (
        f"/structure/departments?faculty_id={a.faculty_a}",
        f"/structure/rooms?building_id={a.building}",
        f"/structure/groups?department_id={a.dept_a}",
        f"/structure/subjects?department_id={a.dept_a}",
        f"/structure/lessons?group_id={a.group_a1}",
        f"/structure/lessons?teacher_id={a.teacher_x.id}",
        f"/structure/lessons?subject_id={a.subj_prog}",
        f"/structure/lessons?term_id={a.term}",
    ):
        assert (await get(client, headers_b, path)).json() == [], path


# --- 4: the expectation table inside one university -----------------------------------

GROUP_CODES = ("CS-21", "CS-22", "EC-21")
SUBJECT_CODES = ("ECON1", "MATH", "PROG")  # sorted by code
LESSON_ORDER = ("a1_prog", "b1_econ", "a1_math", "a2_math")  # weekday, start, group code
ROSTER = {
    "CS-21": ("student_a1", "student_a1b"),
    "CS-22": ("student_a2",),
    "EC-21": ("student_b1",),
}


@dataclass(frozen=True)
class Sees:
    groups: frozenset[str]
    logins: frozenset[str]  # groups whose roster shows logins
    lessons: frozenset[str]
    subjects: frozenset[str]


def sees(groups: str, logins: str, lessons: str, subjects: str) -> Sees:
    return Sees(
        frozenset(groups.split()),
        frozenset(logins.split()),
        frozenset(lessons.split()),
        frozenset(subjects.split()),
    )


EVERYTHING = sees(
    "CS-21 CS-22 EC-21",
    "CS-21 CS-22 EC-21",
    "a1_prog a1_math a2_math b1_econ",
    "PROG MATH ECON1",
)
EXPECTED: dict[str, Sees] = {
    "admin": EVERYTHING,
    "rector": EVERYTHING,
    # Dean's office: every group of its faculty with logins, the faculty's subjects.
    "dean_a": sees("CS-21 CS-22", "CS-21 CS-22", "a1_prog a1_math a2_math", "PROG MATH"),
    "dean_b": sees("EC-21", "EC-21", "b1_econ", "ECON1"),
    # Curator: own group with logins and its full timetable.
    "curator_a": sees("CS-21", "CS-21", "a1_prog a1_math", "PROG MATH"),
    "curator_b": sees("EC-21", "EC-21", "b1_econ", "ECON1"),
    # Teacher: groups they teach (names only), but only the lessons they give.
    "teacher_x": sees("CS-21", "", "a1_prog", "PROG"),
    "teacher_y": sees("CS-21 CS-22", "", "a1_math a2_math", "MATH"),
    "teacher_z": sees("EC-21", "", "b1_econ", "ECON1"),
    # Student: own group (names only) and its whole timetable.
    "student_a1": sees("CS-21", "", "a1_prog a1_math", "PROG MATH"),
    "student_a1b": sees("CS-21", "", "a1_prog a1_math", "PROG MATH"),
    "student_a2": sees("CS-22", "", "a2_math", "MATH"),
    "student_b1": sees("EC-21", "", "b1_econ", "ECON1"),
}


def group_ids(c: Campus) -> dict[str, uuid.UUID]:
    return {"CS-21": c.group_a1, "CS-22": c.group_a2, "EC-21": c.group_b1}


def lesson_ids(c: Campus) -> dict[str, uuid.UUID]:
    return {
        "a1_prog": c.lesson_a1_prog,
        "a1_math": c.lesson_a1_math,
        "a2_math": c.lesson_a2_math,
        "b1_econ": c.lesson_b1_econ,
    }


def subject_ids(c: Campus) -> dict[str, uuid.UUID]:
    return {"PROG": c.subj_prog, "MATH": c.subj_math, "ECON1": c.subj_econ}


def expect_found(response: httpx.Response, found: bool, what: str) -> None:
    if found:
        assert response.status_code == 200, what
    else:
        assert response.status_code == 404, what
        assert response.json() == {"message": "Not found", "code": "not_found"}, what


@pytest.mark.parametrize("who", EXPECTED)
async def test_visibility_table(client: httpx.AsyncClient, world: World, who: str) -> None:
    c = world.a
    want = EXPECTED[who]
    h = await world.h(client, getattr(c, who))

    # Groups: list, detail, roster.
    listed = (await get(client, h, "/structure/groups")).json()
    assert [g["code"] for g in listed] == [code for code in GROUP_CODES if code in want.groups]
    for code, group_id in group_ids(c).items():
        visible = code in want.groups
        expect_found(await get(client, h, f"/structure/groups/{group_id}"), visible, who + code)
        roster = await get(client, h, f"/structure/groups/{group_id}/members")
        expect_found(roster, visible, f"{who} roster {code}")
        if not visible:
            continue
        members = roster.json()
        assert {m["id"] for m in members} == {str(getattr(c, n).id) for n in ROSTER[code]}
        for member in members:
            assert member["full_name"]
            account = next(
                getattr(c, n) for n in ROSTER[code] if str(getattr(c, n).id) == member["id"]
            )
            assert member["login"] == (account.login if code in want.logins else None), (who, code)

    # Lessons: list in timetable order, detail.
    lessons = (await get(client, h, "/structure/lessons")).json()
    ids = lesson_ids(c)
    assert [item["id"] for item in lessons] == [
        str(ids[key]) for key in LESSON_ORDER if key in want.lessons
    ]
    for key, lesson_id in ids.items():
        response = await get(client, h, f"/structure/lessons/{lesson_id}")
        expect_found(response, key in want.lessons, f"{who} lesson {key}")

    # Subjects.
    subjects = (await get(client, h, "/structure/subjects")).json()
    assert [s["code"] for s in subjects] == [s for s in SUBJECT_CODES if s in want.subjects]
    for code, subject_id in subject_ids(c).items():
        response = await get(client, h, f"/structure/subjects/{subject_id}")
        expect_found(response, code in want.subjects, f"{who} subject {code}")


async def test_teacher_does_not_see_other_lessons_of_the_same_group(
    client: httpx.AsyncClient, world: World
) -> None:
    c = world.a
    h = await world.h(client, c.teacher_x)
    response = await get(client, h, f"/structure/lessons/{c.lesson_a1_math}")
    expect_found(response, False, "teacher_x must not see MATH of CS-21")
    by_group = (await get(client, h, f"/structure/lessons?group_id={c.group_a1}")).json()
    assert [item["id"] for item in by_group] == [str(c.lesson_a1_prog)]


async def test_filters_cannot_widen_the_scope(client: httpx.AsyncClient, world: World) -> None:
    c = world.a
    student = await world.h(client, c.student_a1)
    teacher_x = await world.h(client, c.teacher_x)
    curator = await world.h(client, c.curator_a)
    dean = await world.h(client, c.dean_a)
    empty = (
        (student, f"/structure/lessons?group_id={c.group_b1}"),
        (student, f"/structure/lessons?group_id={c.group_a2}"),
        (student, f"/structure/lessons?subject_id={c.subj_econ}"),
        (student, f"/structure/lessons?teacher_id={c.teacher_y.id}&group_id={c.group_a2}"),
        (student, f"/structure/groups?department_id={c.dept_b}"),
        (student, f"/structure/subjects?department_id={c.dept_b}"),
        (teacher_x, f"/structure/lessons?teacher_id={c.teacher_y.id}"),
        (teacher_x, f"/structure/lessons?group_id={c.group_a2}"),
        (teacher_x, f"/structure/lessons?subject_id={c.subj_math}"),
        (teacher_x, "/structure/lessons?weekday=2"),
        (curator, f"/structure/lessons?group_id={c.group_a2}"),
        (curator, f"/structure/groups?department_id={c.dept_b}"),
        (dean, f"/structure/lessons?group_id={c.group_b1}"),
        (dean, f"/structure/lessons?teacher_id={c.teacher_z.id}"),
        (dean, f"/structure/subjects?department_id={c.dept_b}"),
    )
    for headers, path in empty:
        assert (await get(client, headers, path)).json() == [], path
    # A filter inside the scope narrows, never widens.
    narrowed = await get(client, student, f"/structure/lessons?teacher_id={c.teacher_x.id}")
    assert [item["id"] for item in narrowed.json()] == [str(c.lesson_a1_prog)]
    by_day = await get(client, dean, "/structure/lessons?weekday=3")
    assert [item["id"] for item in by_day.json()] == [str(c.lesson_a2_math)]


async def test_lesson_and_group_shapes(client: httpx.AsyncClient, world: World) -> None:
    c = world.a
    h = await world.h(client, c.admin)
    names = world.names
    lesson = (await get(client, h, f"/structure/lessons/{c.lesson_a1_prog}")).json()
    assert lesson == {
        "id": str(c.lesson_a1_prog),
        "term": {"id": str(c.term), "code": "2026-FALL"},
        "lesson_type": "lecture",
        "group": {"id": str(c.group_a1), "code": "CS-21"},
        "subject": {"id": str(c.subj_prog), "code": "PROG", "name": "Programming"},
        "teacher": {"id": str(c.teacher_x.id), "full_name": names[c.teacher_x.id]},
        "room": {
            "id": str(c.room_101),
            "name": "101",
            "building_id": str(c.building),
            "building_name": "Main A",
        },
        "weekday": 1,
        "starts_at": "09:00",
        "ends_at": "10:30",
        "week_parity": "all",
    }
    no_room = (await get(client, h, f"/structure/lessons/{c.lesson_a1_math}")).json()
    assert no_room["room"] is None
    assert no_room["weekday"] == 2
    assert no_room["lesson_type"] == "practice"
    group = (await get(client, h, f"/structure/groups/{c.group_a1}")).json()
    assert group == {
        "id": str(c.group_a1),
        "code": "CS-21",
        "department_id": str(c.dept_a),
        "curator": {"id": str(c.curator_a.id), "full_name": names[c.curator_a.id]},
        "admission_year": None,  # the campus leaves the year unknown
        "course": None,
    }
    no_curator = (await get(client, h, f"/structure/groups/{c.group_a2}")).json()
    assert no_curator["curator"] is None
    subject = (await get(client, h, f"/structure/subjects/{c.subj_math}")).json()
    assert subject == {
        "id": str(c.subj_math),
        "code": "MATH",
        "name": "Mathematics",
        "department_id": str(c.dept_a),
    }


async def test_lesson_filters_for_the_admin(client: httpx.AsyncClient, world: World) -> None:
    c = world.a
    h = await world.h(client, c.admin)
    ids = lesson_ids(c)

    async def found(query: str) -> list[str]:
        rows = (await get(client, h, f"/structure/lessons?{query}")).json()
        return [row["id"] for row in rows]

    def of(*keys: str) -> list[str]:
        return [str(ids[k]) for k in keys]

    assert await found("weekday=1") == of("a1_prog", "b1_econ")
    assert await found(f"group_id={c.group_a1}") == of("a1_prog", "a1_math")
    assert await found(f"teacher_id={c.teacher_y.id}") == of("a1_math", "a2_math")
    assert await found(f"subject_id={c.subj_math}") == of("a1_math", "a2_math")
    assert await found(f"group_id={c.group_a1}&subject_id={c.subj_math}") == of("a1_math")
    assert await found(f"group_id={uuid.uuid4()}") == []
    assert await found("lesson_type=lecture") == of("a1_prog", "b1_econ")
    assert await found("lesson_type=practice") == of("a1_math")
    assert await found("lesson_type=lab") == of("a2_math")
    assert await found(f"lesson_type=lab&group_id={c.group_a1}") == []
    assert await found(f"term_id={c.term}") == of(*LESSON_ORDER)
    assert await found(f"term_id={c.term}&lesson_type=lab&weekday=3") == of("a2_math")
    assert await found(f"term_id={c.term_spring}") == []
    assert await found(f"term_id={uuid.uuid4()}") == []
    for bad in (
        "weekday=0",
        "weekday=8",
        "group_id=nope",
        "term_id=nope",
        "lesson_type=seminar",
        "lesson_type=",
        "lesson_type=Lecture",
    ):
        assert (await get(client, h, f"/structure/lessons?{bad}")).status_code == 422


async def test_department_filters(client: httpx.AsyncClient, world: World) -> None:
    c = world.a
    h = await world.h(client, c.admin)

    async def codes(path: str) -> list[str]:
        return [row["code"] for row in (await get(client, h, path)).json()]

    assert await codes(f"/structure/groups?department_id={c.dept_a}") == ["CS-21", "CS-22"]
    assert await codes(f"/structure/groups?department_id={c.dept_b}") == ["EC-21"]
    assert await codes(f"/structure/subjects?department_id={c.dept_a}") == ["MATH", "PROG"]
    assert await codes(f"/structure/subjects?department_id={c.dept_b}") == ["ECON1"]


# --- terms and education weeks ---------------------------------------------------------


def term_json(c: Campus, week: Json = None) -> Json:
    return {
        "id": str(c.term),
        "code": "2026-FALL",
        "name": "Fall 2026",
        "starts_on": "2026-09-01",
        "ends_on": "2027-01-17",
        "weeks": 20,
        "week": week,
    }


def spring_json(c: Campus, week: Json = None) -> Json:
    return {
        "id": str(c.term_spring),
        "code": "2027-SPRING",
        "name": "Spring 2027",
        "starts_on": "2027-02-01",
        "ends_on": "2027-05-30",
        "weeks": 17,
        "week": week,
    }


@pytest.mark.parametrize("who", EXPECTED)
async def test_everyone_reads_the_terms(client: httpx.AsyncClient, world: World, who: str) -> None:
    """Terms are reference data without personal data: every role sees all of them, also
    the terms in which the person has no lessons."""
    c = world.a
    h = await world.h(client, getattr(c, who))
    assert (await get(client, h, "/structure/terms")).json() == [term_json(c), spring_json(c)]
    assert (await get(client, h, f"/structure/terms/{c.term}")).json() == term_json(c)
    assert (await get(client, h, f"/structure/terms/{c.term_spring}")).json() == spring_json(c)
    missing = await get(client, h, f"/structure/terms/{uuid.uuid4()}")
    expect_found(missing, False, who)


# The fall term starts on Tuesday 2026-09-01 and ends on Sunday 2027-01-17.
FALL_WEEKS: list[tuple[str, Json]] = [
    ("2026-08-31", None),  # the day before the start (the Monday of week 1)
    ("2026-09-01", {"number": 1, "parity": "odd"}),  # the first day
    ("2026-09-06", {"number": 1, "parity": "odd"}),  # Sunday of the short first week
    ("2026-09-07", {"number": 2, "parity": "even"}),
    ("2026-12-31", {"number": 18, "parity": "even"}),
    ("2027-01-01", {"number": 18, "parity": "even"}),  # same week across the year boundary
    ("2027-01-04", {"number": 19, "parity": "odd"}),
    ("2027-01-17", {"number": 20, "parity": "even"}),  # the last day
    ("2027-01-18", None),  # the day after the end
]


@pytest.mark.parametrize(("day", "week"), FALL_WEEKS, ids=[day for day, _ in FALL_WEEKS])
async def test_term_answers_the_education_week_of_a_date(
    client: httpx.AsyncClient, world: World, day: str, week: Json
) -> None:
    c = world.a
    h = await world.h(client, c.student_a1)
    one = await get(client, h, f"/structure/terms/{c.term}?date={day}")
    assert one.json() == term_json(c, week)
    listed = (await get(client, h, f"/structure/terms?date={day}")).json()
    assert listed == [term_json(c, week), spring_json(c)]  # spring has not started


async def test_each_term_counts_its_own_weeks(client: httpx.AsyncClient, world: World) -> None:
    c = world.a
    h = await world.h(client, c.teacher_x)
    listed = (await get(client, h, "/structure/terms?date=2027-02-08")).json()
    assert listed == [term_json(c), spring_json(c, {"number": 2, "parity": "even"})]


@pytest.mark.parametrize("bad", ["date=tomorrow", "date=2026-13-01", "date=2026-02-30", "date="])
async def test_term_date_must_be_a_date(client: httpx.AsyncClient, world: World, bad: str) -> None:
    c = world.a
    h = await world.h(client, c.admin)
    for path in ("/structure/terms", f"/structure/terms/{c.term}"):
        response = await get(client, h, f"{path}?{bad}")
        assert response.status_code == 422, path
        assert response.json()["code"] == "validation_error"


async def test_terms_of_another_university_are_not_found(
    client: httpx.AsyncClient, world: World
) -> None:
    """Same codes in both universities, different rows: B never reads A's term by id."""
    b = second(world)
    assert b.term != world.a.term
    for who in ("admin", "rector", "dean_a", "curator_a", "teacher_x", "student_a1"):
        h = await world.h(client, getattr(b, who))
        for term_id in (world.a.term, world.a.term_spring):
            response = await get(client, h, f"/structure/terms/{term_id}?date=2026-09-01")
            expect_found(response, False, who)
        listed = (await get(client, h, "/structure/terms")).json()
        assert [t["id"] for t in listed] == [str(b.term), str(b.term_spring)]


async def test_student_timetable_carries_term_and_type(
    client: httpx.AsyncClient, world: World
) -> None:
    c = world.a
    h = await world.h(client, c.student_a1)
    lessons = (await get(client, h, f"/structure/lessons?term_id={c.term}")).json()
    assert [(row["subject"]["code"], row["lesson_type"], row["term"]) for row in lessons] == [
        ("PROG", "lecture", {"id": str(c.term), "code": "2026-FALL"}),
        ("MATH", "practice", {"id": str(c.term), "code": "2026-FALL"}),
    ]
    # Filters narrow only inside the student's own scope.
    assert (await get(client, h, "/structure/lessons?lesson_type=lab")).json() == []
    other_group = f"/structure/lessons?lesson_type=lab&group_id={c.group_a2}"
    assert (await get(client, h, other_group)).json() == []


async def test_next_term_timetable_sits_next_to_the_current_one(
    client: httpx.AsyncClient, fresh: World, app_engine: AsyncEngine
) -> None:
    c = fresh.a
    async with app_engine.begin() as conn:
        await set_tenant(conn, c.university_id)
        spring_lesson = await insert(
            conn,
            "lessons",
            term_id=c.term_spring,
            group_id=c.group_a1,
            subject_id=c.subj_prog,
            teacher_id=c.teacher_y.id,
            weekday=1,
            starts_at=time(9),
            ends_at=time(10, 30),
            lesson_type="lab",
        )
    h = await fresh.h(client, c.student_a1)
    everything = (await get(client, h, "/structure/lessons")).json()
    # Ordered by term first, then the timetable order inside a term.
    assert [row["id"] for row in everything] == [
        str(c.lesson_a1_prog),
        str(c.lesson_a1_math),
        str(spring_lesson),
    ]
    fall = (await get(client, h, f"/structure/lessons?term_id={c.term}")).json()
    assert [row["id"] for row in fall] == [str(c.lesson_a1_prog), str(c.lesson_a1_math)]
    spring = (await get(client, h, f"/structure/lessons?term_id={c.term_spring}")).json()
    assert [(row["id"], row["term"]["code"], row["lesson_type"]) for row in spring] == [
        (str(spring_lesson), "2027-SPRING", "lab")
    ]
    # A student of another group does not learn about it through the term filter.
    outsider = await fresh.h(client, c.student_a2)
    path = f"/structure/lessons?term_id={c.term_spring}"
    assert (await get(client, outsider, path)).json() == []
    assert (await get(client, outsider, f"/structure/lessons/{spring_lesson}")).status_code == 404


# --- directory: every role of the university reads it ---------------------------------


@pytest.mark.parametrize("who", EXPECTED)
async def test_everyone_reads_the_directory(
    client: httpx.AsyncClient, world: World, who: str
) -> None:
    c = world.a
    h = await world.h(client, getattr(c, who))

    faculties = (await get(client, h, "/structure/faculties")).json()
    assert [(f["code"], f["name"]) for f in faculties] == [
        ("FEB", "Economics and Business"),
        ("FIT", "Information Technology"),
    ]
    departments = (await get(client, h, "/structure/departments")).json()
    assert [d["code"] for d in departments] == ["CS", "ECON"]
    assert departments[0]["faculty_id"] == str(c.faculty_a)
    only_fit = await get(client, h, f"/structure/departments?faculty_id={c.faculty_a}")
    assert [d["code"] for d in only_fit.json()] == ["CS"]
    assert (await get(client, h, f"/structure/departments?faculty_id={uuid.uuid4()}")).json() == []
    buildings = (await get(client, h, "/structure/buildings")).json()
    assert buildings == [{"id": str(c.building), "name": "Main A", "maps_url": None}]
    rooms = (await get(client, h, "/structure/rooms")).json()
    assert rooms == [
        {"id": str(c.room_101), "building_id": str(c.building), "name": "101", "capacity": None}
    ]
    assert len((await get(client, h, f"/structure/rooms?building_id={c.building}")).json()) == 1
    assert (await get(client, h, f"/structure/rooms?building_id={uuid.uuid4()}")).json() == []


async def test_building_shows_its_own_map_link(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine
) -> None:
    w = await make_world(app_engine, owner_engine, second=True)
    assert w.b is not None
    link = "https://2gis.kz/kyzylorda/geo/70000001062457313"
    save = text("UPDATE buildings SET maps_url = :url WHERE id = :id")
    async with app_engine.begin() as conn:
        await set_tenant(conn, w.a.university_id)
        await conn.execute(save, {"url": link, "id": w.a.building})

    own = (await get(client, await w.h(client, w.a.student_a1), "/structure/buildings")).json()
    assert own == [{"id": str(w.a.building), "name": "Main A", "maps_url": link}]
    other = (await get(client, await w.h(client, w.b.student_a1), "/structure/buildings")).json()
    assert other == [{"id": str(w.b.building), "name": "Main B", "maps_url": None}]

    # The link ends up in an `href`: anything but https is refused by the database.
    async with app_engine.connect() as conn:
        await set_tenant(conn, w.a.university_id)
        with pytest.raises(IntegrityError):
            await conn.execute(save, {"url": "javascript:alert(1)", "id": w.a.building})


async def test_university_admin_adds_a_building(client: httpx.AsyncClient, world: World) -> None:
    c = world.a
    admin = await world.h(client, c.admin)
    created = await client.post(
        "/structure/buildings",
        headers=admin,
        json={"name": "New Wing", "maps_url": "https://2gis.kz/x"},
    )
    assert created.status_code == 201
    out = created.json()
    assert out["name"] == "New Wing"
    assert out["maps_url"] == "https://2gis.kz/x"
    assert uuid.UUID(out["id"])

    listed = (await get(client, admin, "/structure/buildings")).json()
    assert {"id": out["id"], "name": "New Wing", "maps_url": "https://2gis.kz/x"} in listed

    # The same name twice, even for another university, is a conflict only within one's own.
    dup = await client.post("/structure/buildings", headers=admin, json={"name": "New Wing"})
    assert dup.status_code == 409
    assert dup.json()["code"] == "conflict"

    # http (not https) is a plain 422, never a raw database error.
    bad = await client.post(
        "/structure/buildings", headers=admin, json={"name": "Other", "maps_url": "http://x"}
    )
    assert bad.status_code == 422


@pytest.mark.parametrize("who", ["rector", "dean_a", "curator_a", "teacher_x", "student_a1"])
async def test_only_the_admin_adds_a_building(
    client: httpx.AsyncClient, world: World, who: str
) -> None:
    headers = await world.h(client, getattr(world.a, who))
    response = await client.post("/structure/buildings", headers=headers, json={"name": "X"})
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden"


async def test_university_admin_renames_a_building(client: httpx.AsyncClient, world: World) -> None:
    c = world.a
    admin = await world.h(client, c.admin)
    renamed = await client.patch(
        f"/structure/buildings/{c.building}", headers=admin, json={"name": "Main A renamed"}
    )
    assert renamed.status_code == 200
    assert renamed.json() == {"id": str(c.building), "name": "Main A renamed", "maps_url": None}
    listed = (await get(client, admin, "/structure/buildings")).json()
    assert listed[0]["name"] == "Main A renamed"

    # Renaming to another building's own name is a conflict.
    other = await client.post("/structure/buildings", headers=admin, json={"name": "Spare"})
    assert other.status_code == 201
    dup = await client.patch(
        f"/structure/buildings/{c.building}", headers=admin, json={"name": "Spare"}
    )
    assert dup.status_code == 409
    assert dup.json()["code"] == "conflict"

    assert world.b is not None
    admin_b = await world.h(client, world.b.admin)
    missing = await client.patch(
        f"/structure/buildings/{c.building}", headers=admin_b, json={"name": "Stolen"}
    )
    assert missing.status_code == 404


async def test_university_admin_sets_and_clears_a_building_map_link(
    client: httpx.AsyncClient, fresh: World
) -> None:
    c = fresh.a
    admin = await fresh.h(client, c.admin)
    path = f"/structure/buildings/{c.building}"
    link = "https://2gis.kz/kyzylorda/geo/70000001062457313"

    linked = await client.patch(path, headers=admin, json={"maps_url": link})
    assert linked.status_code == 200
    assert linked.json() == {"id": str(c.building), "name": "Main A", "maps_url": link}
    listed = (await get(client, admin, "/structure/buildings")).json()
    assert listed[0]["maps_url"] == link

    # A name alone leaves the link as it was; null takes it away.
    renamed = await client.patch(path, headers=admin, json={"name": "Main A2"})
    assert renamed.json()["maps_url"] == link
    cleared = await client.patch(path, headers=admin, json={"maps_url": None})
    assert cleared.json() == {"id": str(c.building), "name": "Main A2", "maps_url": None}

    for body in (
        {"maps_url": "javascript:alert(1)"},
        {"maps_url": "http://2gis.kz/x"},
        {},
        {"name": None},
    ):
        refused = await client.patch(path, headers=admin, json=body)
        assert refused.status_code == 422, body


@pytest.mark.parametrize("who", ["rector", "dean_a", "curator_a", "teacher_x", "student_a1"])
async def test_only_the_admin_renames_a_building(
    client: httpx.AsyncClient, world: World, who: str
) -> None:
    headers = await world.h(client, getattr(world.a, who))
    response = await client.patch(
        f"/structure/buildings/{world.a.building}", headers=headers, json={"name": "X"}
    )
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden"


async def test_university_admin_deletes_an_empty_building(
    client: httpx.AsyncClient, world: World
) -> None:
    c = world.a
    admin = await world.h(client, c.admin)
    created = await client.post("/structure/buildings", headers=admin, json={"name": "Empty"})
    building_id = created.json()["id"]

    gone = await client.delete(f"/structure/buildings/{building_id}", headers=admin)
    assert gone.status_code == 204
    listed = (await get(client, admin, "/structure/buildings")).json()
    assert building_id not in [b["id"] for b in listed]

    # A building with rooms refuses: real schedule and grade history live on it.
    occupied = await client.delete(f"/structure/buildings/{c.building}", headers=admin)
    assert occupied.status_code == 409
    assert occupied.json()["code"] == "building_has_rooms"

    missing = await client.delete(f"/structure/buildings/{uuid.uuid4()}", headers=admin)
    assert missing.status_code == 404


@pytest.mark.parametrize("who", ["rector", "dean_a", "curator_a", "teacher_x", "student_a1"])
async def test_only_the_admin_deletes_a_building(
    client: httpx.AsyncClient, world: World, who: str
) -> None:
    headers = await world.h(client, getattr(world.a, who))
    response = await client.delete(f"/structure/buildings/{world.a.building}", headers=headers)
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden"


async def test_university_admin_adds_a_room(client: httpx.AsyncClient, world: World) -> None:
    c = world.a
    admin = await world.h(client, c.admin)
    created = await client.post(
        "/structure/rooms",
        headers=admin,
        json={"building_id": str(c.building), "name": "205", "capacity": 40},
    )
    assert created.status_code == 201
    out = created.json()
    assert out["name"] == "205"
    assert out["building_id"] == str(c.building)
    assert out["capacity"] == 40
    assert uuid.UUID(out["id"])
    listed = (await get(client, admin, f"/structure/rooms?building_id={c.building}")).json()
    assert {
        "id": out["id"],
        "building_id": str(c.building),
        "name": "205",
        "capacity": 40,
    } in listed

    # Already there, by name, in that building.
    dup = await client.post(
        "/structure/rooms", headers=admin, json={"building_id": str(c.building), "name": "101"}
    )
    assert dup.status_code == 409
    assert dup.json()["code"] == "conflict"

    missing = await client.post(
        "/structure/rooms", headers=admin, json={"building_id": str(uuid.uuid4()), "name": "X"}
    )
    assert missing.status_code == 404

    bad = await client.post(
        "/structure/rooms", headers=admin, json={"building_id": str(c.building), "name": ""}
    )
    assert bad.status_code == 422


@pytest.mark.parametrize("who", ["rector", "dean_a", "curator_a", "teacher_x", "student_a1"])
async def test_only_the_admin_adds_a_room(
    client: httpx.AsyncClient, world: World, who: str
) -> None:
    headers = await world.h(client, getattr(world.a, who))
    response = await client.post(
        "/structure/rooms",
        headers=headers,
        json={"building_id": str(world.a.building), "name": "X"},
    )
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden"


async def test_deleting_a_room_unlinks_its_lessons_instead_of_losing_them(
    client: httpx.AsyncClient, fresh: World
) -> None:
    """Deletes the campus's own seeded room 101, so this needs its own fresh university:
    `world` is shared (module-scoped) and other tests still expect that room to exist."""
    c = fresh.a
    admin = await fresh.h(client, c.admin)
    before = (await get(client, admin, f"/structure/lessons/{c.lesson_a1_prog}")).json()
    assert before["room"] == {
        "id": str(c.room_101),
        "name": "101",
        "building_id": str(c.building),
        "building_name": "Main A",
    }

    removed = await client.delete(f"/structure/rooms/{c.room_101}", headers=admin)
    assert removed.status_code == 204

    # The lesson itself, its subject, group and teacher: all untouched, just no room.
    after = (await get(client, admin, f"/structure/lessons/{c.lesson_a1_prog}")).json()
    assert after == {**before, "room": None}

    listed = (await get(client, admin, "/structure/rooms")).json()
    assert str(c.room_101) not in [r["id"] for r in listed]

    missing = await client.delete(f"/structure/rooms/{uuid.uuid4()}", headers=admin)
    assert missing.status_code == 404


@pytest.mark.parametrize("who", ["rector", "dean_a", "curator_a", "teacher_x", "student_a1"])
async def test_only_the_admin_deletes_a_room(
    client: httpx.AsyncClient, world: World, who: str
) -> None:
    headers = await world.h(client, getattr(world.a, who))
    response = await client.delete(f"/structure/rooms/{world.a.room_101}", headers=headers)
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden"


@pytest.mark.parametrize("who", ["student_a1", "teacher_x", "curator_a", "admin"])
async def test_room_occupancy_is_whole_and_anonymous(
    client: httpx.AsyncClient, world: World, who: str
) -> None:
    c = world.a
    h = await world.h(client, getattr(c, who))
    rows = (await get(client, h, f"/structure/rooms/occupancy?term_id={c.term}")).json()
    slot = {
        "room_id": str(c.room_101),
        "starts_at": "09:00",
        "ends_at": "10:30",
        "week_parity": "all",
    }
    # Two groups have a lecture in 101 on Monday: one row, the same for every role, and
    # nothing about the group, the subject or the teacher.
    assert rows == [
        {**slot, "lesson_type": "lab", "weekday": 3},
        {**slot, "lesson_type": "lecture", "weekday": 1},
    ]
    url = f"/structure/rooms/occupancy?term_id={c.term}&building_id"
    assert (await get(client, h, f"{url}={c.building}")).json() == rows
    assert (await get(client, h, f"{url}={uuid.uuid4()}")).json() == []


async def test_room_occupancy_of_another_university_is_empty(
    client: httpx.AsyncClient, world: World
) -> None:
    assert world.b is not None
    h = await world.h(client, world.a.admin)
    other = await get(client, h, f"/structure/rooms/occupancy?term_id={world.b.term}")
    assert other.json() == []


# --- 5: pagination --------------------------------------------------------------------


@pytest.mark.parametrize("label", [*LISTS, "members"])
@pytest.mark.parametrize("query", ["limit=0", "limit=501", "limit=-1", "offset=-1", "limit=x"])
async def test_pagination_bounds(
    client: httpx.AsyncClient, world: World, label: str, query: str
) -> None:
    h = await world.h(client, world.a.admin)
    _, path, _ = ROUTES[label](world.a)
    response = await get(client, h, f"{path}?{query}")
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


async def test_pagination_pages_through_a_stable_order(
    client: httpx.AsyncClient, world: World
) -> None:
    h = await world.h(client, world.a.admin)
    codes = [f["code"] for f in (await get(client, h, "/structure/faculties")).json()]
    assert codes == ["FEB", "FIT"]
    first = await get(client, h, "/structure/faculties?limit=1")
    second_page = await get(client, h, "/structure/faculties?limit=1&offset=1")
    beyond = await get(client, h, "/structure/faculties?offset=2")
    assert [f["code"] for f in first.json()] == ["FEB"]
    assert [f["code"] for f in second_page.json()] == ["FIT"]
    assert beyond.json() == []
    top = await get(client, h, "/structure/faculties?limit=500")
    assert top.status_code == 200
    page = await get(client, h, "/structure/lessons?offset=1&limit=2")
    assert [i["id"] for i in page.json()] == [
        str(lesson_ids(world.a)[k]) for k in LESSON_ORDER[1:3]
    ]


async def test_groups_carry_the_year_of_admission_and_the_course(
    client: httpx.AsyncClient, fresh: World, app_engine: AsyncEngine
) -> None:
    c = fresh.a
    today = datetime.now(UTC).date()
    admitted = today.year - 1
    async with app_engine.begin() as conn:
        await set_tenant(conn, c.university_id)
        await conn.execute(
            text("UPDATE study_groups SET admission_year = :y WHERE id = :id"),
            {"y": admitted, "id": c.group_a1},
        )
    h = await fresh.h(client, c.admin)
    groups = {g["code"]: g for g in (await get(client, h, "/structure/groups")).json()}
    assert groups["CS-21"]["admission_year"] == admitted
    assert groups["CS-21"]["course"] == course_on(admitted, today)
    assert groups["CS-21"]["course"] is not None
    assert groups["CS-22"]["admission_year"] is None
    assert groups["CS-22"]["course"] is None
    one = (await get(client, h, f"/structure/groups/{c.group_a1}")).json()
    assert (one["admission_year"], one["course"]) == (admitted, course_on(admitted, today))


# --- PUT curator ----------------------------------------------------------------------


async def put_curator(
    client: httpx.AsyncClient, headers: Headers, group: uuid.UUID, curator: Json
) -> httpx.Response:
    return await client.put(
        f"/structure/groups/{group}/curator", json={"curator_id": curator}, headers=headers
    )


async def events(engine: AsyncEngine, university_id: uuid.UUID, event: str) -> list[dict[str, Any]]:
    async with engine.begin() as conn:
        await set_tenant(conn, university_id)
        rows = await conn.execute(
            text(
                "SELECT subject_id, actor_id, actor_kind, details FROM auth_events"
                " WHERE event = :e ORDER BY occurred_at"
            ),
            {"e": event},
        )
        return [dict(r) for r in rows.mappings()]


@pytest.mark.parametrize("who", ["student_a1", "teacher_x", "teacher_y", "curator_a"])
async def test_only_staff_above_curator_may_assign(
    client: httpx.AsyncClient, world: World, who: str
) -> None:
    c = world.a
    h = await world.h(client, getattr(c, who))
    # Even on a group the person can see: the role itself may not use the endpoint.
    response = await put_curator(client, h, c.group_a1, str(c.curator_b.id))
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden"


async def test_dean_assigns_only_inside_the_faculty(
    client: httpx.AsyncClient, world: World
) -> None:
    c = world.a
    dean_a = await world.h(client, c.dean_a)
    dean_b = await world.h(client, c.dean_b)
    other_faculty = await put_curator(client, dean_a, c.group_b1, str(c.curator_a.id))
    assert other_faculty.status_code == 404
    assert other_faculty.json()["code"] == "not_found"
    assert (await put_curator(client, dean_b, c.group_a1, str(c.curator_b.id))).status_code == 404
    assert (await put_curator(client, dean_b, c.group_a2, None)).status_code == 404
    admin = await world.h(client, c.admin)
    group = await get(client, admin, f"/structure/groups/{c.group_b1}")
    assert group.json()["curator"]["id"] == str(c.curator_b.id)


async def test_dean_assigns_and_removes_a_curator(
    client: httpx.AsyncClient, fresh: World, app_engine: AsyncEngine
) -> None:
    c = fresh.a
    dean = await fresh.h(client, c.dean_a)
    curator_a_headers = await fresh.h(client, c.curator_a)
    uni = c.university_id
    # CS-22 has no curator, so curator_a cannot see it yet.
    assert (
        await get(client, curator_a_headers, f"/structure/groups/{c.group_a2}")
    ).status_code == 404

    response = await put_curator(client, dean, c.group_a2, str(c.curator_a.id))
    assert response.status_code == 200
    assert response.json() == {
        "id": str(c.group_a2),
        "code": "CS-22",
        "department_id": str(c.dept_a),
        "curator": {"id": str(c.curator_a.id), "full_name": fresh.names[c.curator_a.id]},
        "admission_year": None,
        "course": None,
    }
    assigned = await events(app_engine, uni, "curator_assigned")
    assert len(assigned) == 1
    assert assigned[0]["subject_id"] == c.curator_a.id
    assert assigned[0]["actor_id"] == c.dean_a.id
    assert assigned[0]["actor_kind"] == "user"
    assert assigned[0]["details"] == {"group_id": str(c.group_a2), "previous": None}
    # The new curator now sees the group and its roster with logins.
    roster = await get(client, curator_a_headers, f"/structure/groups/{c.group_a2}/members")
    assert [m["login"] for m in roster.json()] == [c.student_a2.login]

    # The same value again changes nothing and is not audited a second time.
    assert (await put_curator(client, dean, c.group_a2, str(c.curator_a.id))).status_code == 200
    assert len(await events(app_engine, uni, "curator_assigned")) == 1

    # Replace.
    assert (await put_curator(client, dean, c.group_a2, str(c.curator_b.id))).status_code == 200
    replaced = (await events(app_engine, uni, "curator_assigned"))[-1]
    assert replaced["subject_id"] == c.curator_b.id
    assert replaced["details"] == {"group_id": str(c.group_a2), "previous": str(c.curator_a.id)}
    assert (
        await get(client, curator_a_headers, f"/structure/groups/{c.group_a2}")
    ).status_code == 404

    # Remove: the audit subject is the curator who was removed.
    removed = await put_curator(client, dean, c.group_a2, None)
    assert removed.status_code == 200
    assert removed.json()["curator"] is None
    last = (await events(app_engine, uni, "curator_assigned"))[-1]
    assert last["subject_id"] == c.curator_b.id
    assert last["details"] == {"group_id": str(c.group_a2), "previous": str(c.curator_b.id)}
    assert len(await events(app_engine, uni, "curator_assigned")) == 3
    # Removing nothing is not an event.
    assert (await put_curator(client, dean, c.group_a2, None)).status_code == 200
    assert len(await events(app_engine, uni, "curator_assigned")) == 3
    shown = await get(client, dean, f"/structure/groups/{c.group_a2}")
    assert shown.json()["curator"] is None


async def test_admin_and_rector_assign_any_group(
    client: httpx.AsyncClient, fresh: World, app_engine: AsyncEngine
) -> None:
    c = fresh.a
    admin = await fresh.h(client, c.admin)
    rector = await fresh.h(client, c.rector)
    response = await put_curator(client, admin, c.group_b1, str(c.curator_a.id))
    assert response.status_code == 200
    assert response.json()["curator"]["id"] == str(c.curator_a.id)
    response = await put_curator(client, rector, c.group_a1, str(c.curator_b.id))
    assert response.status_code == 200
    assert response.json()["code"] == "CS-21"
    events_seen = await events(app_engine, c.university_id, "curator_assigned")
    assert [e["actor_id"] for e in events_seen] == [c.admin.id, c.rector.id]


async def test_curator_target_is_validated(
    client: httpx.AsyncClient, fresh: World, app_engine: AsyncEngine
) -> None:
    c = fresh.a
    dean = await fresh.h(client, c.dean_a)
    for not_curator in (c.teacher_x, c.student_a1, c.dean_b, c.admin, c.rector):
        response = await put_curator(client, dean, c.group_a2, str(not_curator.id))
        assert response.status_code == 422, not_curator.login
        assert response.json()["code"] == "not_a_curator"
    unknown = await put_curator(client, dean, c.group_a2, str(uuid.uuid4()))
    assert unknown.status_code == 422
    assert unknown.json()["code"] == "unknown_curator"
    # A deactivated curator cannot be appointed.
    async with app_engine.begin() as conn:
        await set_tenant(conn, c.university_id)
        await conn.execute(
            text("UPDATE users SET is_active = false WHERE id = :i"), {"i": c.curator_b.id}
        )
    inactive = await put_curator(client, dean, c.group_a2, str(c.curator_b.id))
    assert inactive.status_code == 422
    assert inactive.json()["code"] == "not_a_curator"
    # Malformed bodies are rejected before anything happens.
    headers = dean
    for body in ({}, {"curator_id": "nope"}, {"curator_id": 5}):
        response = await client.put(
            f"/structure/groups/{c.group_a2}/curator", json=body, headers=headers
        )
        assert response.status_code == 422, body
    assert await events(app_engine, c.university_id, "curator_assigned") == []
    shown = await get(client, dean, f"/structure/groups/{c.group_a2}")
    assert shown.json()["curator"] is None


# --- DELETE lesson --------------------------------------------------------------------


@pytest.mark.parametrize("who", [name for name in EXPECTED if name != "admin"])
async def test_only_the_university_admin_may_delete_a_lesson(
    client: httpx.AsyncClient, world: World, who: str
) -> None:
    c = world.a
    h = await world.h(client, getattr(c, who))
    response = await client.delete(f"/structure/lessons/{c.lesson_a1_prog}", headers=h)
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden"
    admin = await world.h(client, c.admin)
    assert (await get(client, admin, f"/structure/lessons/{c.lesson_a1_prog}")).status_code == 200


async def test_admin_deletes_a_lesson_and_it_is_audited(
    client: httpx.AsyncClient, fresh: World, app_engine: AsyncEngine
) -> None:
    c = fresh.a
    admin = await fresh.h(client, c.admin)
    response = await client.delete(f"/structure/lessons/{c.lesson_a1_prog}", headers=admin)
    assert response.status_code == 204
    assert response.content == b""
    assert (await get(client, admin, f"/structure/lessons/{c.lesson_a1_prog}")).status_code == 404
    again = await client.delete(f"/structure/lessons/{c.lesson_a1_prog}", headers=admin)
    assert again.status_code == 404
    assert again.json()["code"] == "not_found"
    unknown = await client.delete(f"/structure/lessons/{uuid.uuid4()}", headers=admin)
    assert unknown.status_code == 404
    remaining = (await get(client, admin, "/structure/lessons")).json()
    assert [i["id"] for i in remaining] == [
        str(c.lesson_b1_econ),
        str(c.lesson_a1_math),
        str(c.lesson_a2_math),
    ]
    deleted = await events(app_engine, c.university_id, "lesson_deleted")
    assert len(deleted) == 1
    assert deleted[0]["subject_id"] is None
    assert deleted[0]["actor_id"] == c.admin.id
    assert deleted[0]["actor_kind"] == "user"
    assert deleted[0]["details"] == {
        "lesson_id": str(c.lesson_a1_prog),
        "term_id": str(c.term),
        "lesson_type": "lecture",
        "group_id": str(c.group_a1),
        "lesson_subject_id": str(c.subj_prog),
        "teacher_id": str(c.teacher_x.id),
        "weekday": 1,
        "starts_at": "09:00",
        "week_parity": "all",
    }
    # The teacher no longer sees the lesson (nor the group they only taught through it).
    teacher = await fresh.h(client, c.teacher_x)
    assert (await get(client, teacher, "/structure/lessons")).json() == []
    assert (await get(client, teacher, f"/structure/groups/{c.group_a1}")).status_code == 404
