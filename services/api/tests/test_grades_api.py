"""Grades and their audit log (B3, AS3) against real Postgres.

Campus and people: `tests/structure_helpers.py`. Dates used below, all in the fall term
(Tue 2026-09-01 .. Sun 2027-01-17) and in the past:

- Mon 2026-11-23: CS-21 PROG (teacher_x), EC-21 ECON (teacher_z)
- Tue 2026-11-24: CS-21 MATH (teacher_y)

Tests that write get a fresh university of their own.
"""

import asyncio
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.grades.chain import GENESIS
from app.main import create_app
from app.security import ratelimit
from tests.auth_helpers import client_for
from tests.structure_helpers import Campus, insert, set_tenant
from tests.test_structure_api import World, make_world

MONDAY = date(2026, 11, 23)
TUESDAY = date(2026, 11, 24)

Json = Any


@pytest.fixture(scope="module")
async def world(app_engine: AsyncEngine, owner_engine: AsyncEngine) -> World:
    """Two universities, read-only use (plus one grade per university, set once)."""
    return await make_world(app_engine, owner_engine, second=True)


@pytest.fixture
async def fresh(app_engine: AsyncEngine, owner_engine: AsyncEngine) -> World:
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


def class_url(student: uuid.UUID, lesson: uuid.UUID) -> str:
    return f"/grades/{student}/lessons/{lesson}"


def milestone_url(student: uuid.UUID, subject: uuid.UUID, kind: str) -> str:
    return f"/grades/{student}/subjects/{subject}/{kind}"


async def put_class(
    client: httpx.AsyncClient,
    world: World,
    who: str,
    student: str,
    lesson: str,
    points: int,
    *,
    held_on: date = MONDAY,
    reason: str | None = None,
    campus: Campus | None = None,
) -> httpx.Response:
    c = campus or world.a
    body: dict[str, Json] = {"held_on": held_on.isoformat(), "points": points}
    if reason is not None:
        body["reason"] = reason
    return await client.put(
        class_url(getattr(c, student).id, getattr(c, f"lesson_{lesson}")),
        json=body,
        headers=await world.h(client, getattr(c, who)),
    )


async def grade_events(engine: AsyncEngine, university_id: uuid.UUID) -> list[dict[str, Any]]:
    async with engine.begin() as conn:
        await set_tenant(conn, university_id)
        rows = await conn.execute(text("SELECT * FROM grade_events ORDER BY seq"))
        return [dict(r._mapping) for r in rows]


# --- the happy path and the chain -------------------------------------------------------


async def test_teacher_sets_and_corrects_a_class_grade(
    client: httpx.AsyncClient, fresh: World, app_engine: AsyncEngine
) -> None:
    c = fresh.a
    first = await put_class(client, fresh, "teacher_x", "student_a1", "a1_prog", 80)
    assert first.status_code == 200, first.text
    grade = first.json()
    assert grade["points"] == 80
    assert grade["kind"] == "class"
    assert grade["held_on"] == MONDAY.isoformat()
    assert grade["lesson_id"] == str(c.lesson_a1_prog)
    assert grade["group_id"] == str(c.group_a1)
    assert grade["subject_id"] == str(c.subj_prog)
    assert grade["term_id"] == str(c.term)

    second = await put_class(client, fresh, "teacher_x", "student_a1", "a1_prog", 65)
    assert second.status_code == 200
    assert second.json()["id"] == grade["id"]
    assert second.json()["points"] == 65

    # Same points again: nothing changed, nothing logged.
    same = await put_class(client, fresh, "teacher_x", "student_a1", "a1_prog", 65)
    assert same.status_code == 200

    events = await grade_events(app_engine, c.university_id)
    assert [(e["seq"], e["old_points"], e["new_points"]) for e in events] == [
        (1, None, 80),
        (2, 80, 65),
    ]
    assert events[0]["prev_hash"] == GENESIS
    assert events[1]["prev_hash"] == events[0]["hash"]
    assert all(e["actor_id"] == c.teacher_x.id for e in events)
    assert all(e["actor_role"] == "teacher" for e in events)
    assert all(e["grade_id"] == uuid.UUID(grade["id"]) for e in events)

    for who in ("teacher_x", "student_a1", "curator_a", "dean_a", "rector", "admin"):
        response = await client.get(
            f"/grades/{grade['id']}/history", headers=await fresh.h(client, getattr(c, who))
        )
        assert response.status_code == 200, (who, response.text)
        history = response.json()
        assert history["intact"] is True
        assert history["grade"]["points"] == 65
        assert [(e["seq"], e["old_points"], e["new_points"]) for e in history["events"]] == [
            (1, None, 80),
            (2, 80, 65),
        ]
        assert history["events"][0]["actor_name"] == fresh.names[c.teacher_x.id]
        assert "ip" not in history["events"][0]
        # The link as stored, only for those who verify the chain: to anyone else the
        # hash would let them brute-force the hidden IP and user agent.
        links = [(e["prev_hash"], e["hash"]) for e in history["events"]]
        if who in ("rector", "admin"):
            assert links == [
                (GENESIS, events[0]["hash"]),
                (events[0]["hash"], events[1]["hash"]),
            ]
        else:
            assert links == [(None, None), (None, None)], who

    chain = await client.get("/grades/chain", headers=await fresh.h(client, c.admin))
    assert chain.json() == {"ok": True, "events": 2, "first_broken_seq": None, "unlogged_grades": 0}


async def test_milestones_sit_next_to_class_grades(client: httpx.AsyncClient, fresh: World) -> None:
    c = fresh.a
    h = await fresh.h(client, c.teacher_y)
    for kind, points in (("midterm1", 90), ("midterm2", 75), ("exam", 88)):
        response = await client.put(
            milestone_url(c.student_a1.id, c.subj_math, kind),
            json={"term_id": str(c.term), "points": points},
            headers=h,
        )
        assert response.status_code == 200, response.text
        assert response.json()["kind"] == kind
        assert response.json()["lesson_id"] is None
        assert response.json()["held_on"] is None
    on_class = await put_class(
        client, fresh, "teacher_y", "student_a1", "a1_math", 70, held_on=TUESDAY
    )
    assert on_class.status_code == 200, on_class.text

    listed = await client.get(
        "/grades",
        params={"group_id": str(c.group_a1), "subject_id": str(c.subj_math)},
        headers=h,
    )
    assert sorted((g["kind"], g["points"]) for g in listed.json()) == [
        ("class", 70),
        ("exam", 88),
        ("midterm1", 90),
        ("midterm2", 75),
    ]
    bad_kind = await client.put(
        milestone_url(c.student_a1.id, c.subj_math, "midterm3"),
        json={"term_id": str(c.term), "points": 1},
        headers=h,
    )
    assert bad_kind.status_code == 422


async def test_concurrent_writes_never_fork_the_chain(
    client: httpx.AsyncClient, fresh: World
) -> None:
    c = fresh.a
    await fresh.h(client, c.teacher_x)  # sign in before the burst
    responses = await asyncio.gather(
        *(
            put_class(client, fresh, "teacher_x", student, "a1_prog", points, held_on=MONDAY - week)
            for student in ("student_a1", "student_a1b")
            for points, week in ((50, timedelta(0)), (60, timedelta(weeks=1)))
        )
    )
    assert [r.status_code for r in responses] == [200] * 4
    chain = await client.get("/grades/chain", headers=await fresh.h(client, c.admin))
    assert chain.json()["ok"] is True
    assert chain.json()["events"] == 4


# --- who may write ----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("who", "status"),
    [
        ("teacher_y", 404),  # teaches the group, but not this lesson: does not see it
        ("teacher_z", 404),
        ("curator_a", 403),  # sees the group's timetable, does not teach it
        ("dean_a", 403),
        ("rector", 403),  # reads every grade, writes none
        ("student_a1", 403),
        ("student_a1b", 403),
    ],
)
async def test_only_the_teacher_of_the_class_writes_it(
    client: httpx.AsyncClient, world: World, who: str, status: int
) -> None:
    response = await put_class(client, world, who, "student_a1", "a1_prog", 100)
    assert response.status_code == status, response.text


async def test_the_student_must_be_in_the_lessons_group(
    client: httpx.AsyncClient, world: World
) -> None:
    response = await put_class(client, world, "teacher_x", "student_a2", "a1_prog", 50)
    assert response.status_code == 404


async def test_another_university_is_not_found(client: httpx.AsyncClient, world: World) -> None:
    a, b = world.a, world.b
    assert b is not None
    h = await world.h(client, a.teacher_x)
    for url in (
        class_url(b.student_a1.id, b.lesson_a1_prog),  # their student, their lesson
        class_url(a.student_a1.id, b.lesson_a1_prog),  # my student, their lesson
        class_url(b.student_a1.id, a.lesson_a1_prog),  # their student, my lesson
    ):
        response = await client.put(url, json={"held_on": "2026-11-23", "points": 1}, headers=h)
        assert response.status_code == 404, url
    admin = await world.h(client, a.admin)
    response = await client.put(
        class_url(b.student_a1.id, b.lesson_a1_prog),
        json={"held_on": "2026-11-23", "points": 1, "reason": "probe"},
        headers=admin,
    )
    assert response.status_code == 404
    milestone = await client.put(
        milestone_url(b.student_a1.id, b.subj_math, "exam"),
        json={"term_id": str(b.term), "points": 1, "reason": "probe"},
        headers=admin,
    )
    assert milestone.status_code == 404


@pytest.mark.parametrize(
    ("who", "subject", "term", "status"),
    [
        ("teacher_y", "subj_math", "term", 200),
        ("teacher_x", "subj_math", "term", 404),  # does not teach maths
        ("curator_a", "subj_math", "term", 403),
        ("teacher_y", "subj_math", "term_spring", 404),  # no lessons that term
        ("teacher_y", "subj_econ", "term", 404),
    ],
)
async def test_milestone_writers(
    client: httpx.AsyncClient, fresh: World, who: str, subject: str, term: str, status: int
) -> None:
    c = fresh.a
    response = await client.put(
        milestone_url(c.student_a1.id, getattr(c, subject), "midterm1"),
        json={"term_id": str(getattr(c, term)), "points": 40},
        headers=await fresh.h(client, getattr(c, who)),
    )
    assert response.status_code == status, response.text


async def test_the_university_admin_corrects_only_with_a_reason(
    client: httpx.AsyncClient, fresh: World, app_engine: AsyncEngine
) -> None:
    c = fresh.a
    assert (await put_class(client, fresh, "teacher_x", "student_a1", "a1_prog", 30)).is_success
    for reason in (None, "", "   "):
        response = await put_class(
            client, fresh, "admin", "student_a1", "a1_prog", 35, reason=reason
        )
        assert response.status_code == 422
        assert response.json()["code"] == "reason_required"
    fixed = await put_class(
        client, fresh, "admin", "student_a1", "a1_prog", 35, reason=" Appeal 12/2026 "
    )
    assert fixed.status_code == 200
    last = (await grade_events(app_engine, c.university_id))[-1]
    assert (last["old_points"], last["new_points"]) == (30, 35)
    assert last["actor_role"] == "university_admin"
    assert last["reason"] == "Appeal 12/2026"


# --- what may be written ----------------------------------------------------------------


@pytest.mark.parametrize(
    ("held_on", "code"),
    [
        (TUESDAY, "no_class_that_day"),  # the lesson is on Mondays
        (date(2026, 8, 31), "outside_term"),  # Monday before the term
        (date(2027, 2, 1), "outside_term"),  # Monday of the next term
    ],
)
async def test_the_date_must_be_a_day_of_the_class(
    client: httpx.AsyncClient, world: World, held_on: date, code: str
) -> None:
    response = await put_class(
        client, world, "teacher_x", "student_a1", "a1_prog", 10, held_on=held_on
    )
    assert response.status_code == 422
    assert response.json()["code"] == code


@pytest.mark.parametrize("points", [-1, 101])
async def test_points_are_0_to_100(client: httpx.AsyncClient, world: World, points: int) -> None:
    response = await put_class(client, world, "teacher_x", "student_a1", "a1_prog", points)
    assert response.status_code == 422


async def test_week_parity_and_the_future(
    client: httpx.AsyncClient, fresh: World, app_engine: AsyncEngine
) -> None:
    c = fresh.a
    today = datetime.now(UTC).date()
    async with app_engine.begin() as conn:
        await set_tenant(conn, c.university_id)
        term = await insert(
            conn,
            "terms",
            code="AROUND-TODAY",
            name="Around today",
            starts_on=today - timedelta(days=200),
            ends_on=today + timedelta(days=200),
        )
        row = await conn.execute(
            text(
                "INSERT INTO lessons (term_id, group_id, subject_id, teacher_id, weekday,"
                " starts_at, ends_at, week_parity) VALUES (:term, :g, :s, :t, :w, '12:00',"
                " '13:30', 'odd') RETURNING id"
            ),
            {
                "term": term,
                "g": c.group_a1,
                "s": c.subj_prog,
                "t": c.teacher_x.id,
                "w": today.isoweekday(),
            },
        )
        lesson = uuid.UUID(str(row.scalar_one()))
    h = await fresh.h(client, c.teacher_x)

    async def put(day: date) -> httpx.Response:
        return await client.put(
            class_url(c.student_a1.id, lesson),
            json={"held_on": day.isoformat(), "points": 1},
            headers=h,
        )

    week = timedelta(weeks=1)
    past = today - 4 * week
    # One of `past` and `past - week` is an odd week, the other even.
    answers = {
        (await put(past)).json().get("code"),
        (await put(past - week)).json().get("code"),
    }
    assert answers == {None, "no_class_that_week"}
    future = await put(today + 2 * week)
    assert future.status_code == 422
    assert future.json()["code"] == "in_future"


# --- who sees what ----------------------------------------------------------------------


async def test_read_scope(client: httpx.AsyncClient, fresh: World) -> None:
    c = fresh.a
    assert (await put_class(client, fresh, "teacher_x", "student_a1", "a1_prog", 81)).is_success
    assert (await put_class(client, fresh, "teacher_x", "student_a1b", "a1_prog", 82)).is_success
    on_math = await put_class(
        client, fresh, "teacher_y", "student_a1", "a1_math", 83, held_on=TUESDAY
    )
    assert on_math.is_success
    math_grade = on_math.json()["id"]

    async def seen(who: str, **params: str) -> list[int]:
        response = await client.get(
            "/grades", params=params, headers=await fresh.h(client, getattr(c, who))
        )
        assert response.status_code == 200, response.text
        return sorted(g["points"] for g in response.json())

    assert await seen("student_a1") == [81, 83]  # own grades only
    assert await seen("student_a1b") == [82]
    assert await seen("student_a2") == []
    assert await seen("teacher_x") == [81, 82]  # programming only
    assert await seen("teacher_y") == [83]
    assert await seen("teacher_z") == []
    assert await seen("curator_a") == [81, 82, 83]
    assert await seen("curator_b") == []
    assert await seen("dean_a") == [81, 82, 83]
    assert await seen("dean_b") == []
    assert await seen("rector") == [81, 82, 83]
    assert await seen("admin") == [81, 82, 83]
    # Filters narrow, never widen.
    assert await seen("student_a1b", student_id=str(c.student_a1.id)) == []
    assert await seen("teacher_x", subject_id=str(c.subj_math)) == []
    assert await seen("admin", subject_id=str(c.subj_math)) == [83]

    for who, status in (("teacher_x", 404), ("student_a1b", 404), ("student_a1", 200)):
        response = await client.get(
            f"/grades/{math_grade}/history", headers=await fresh.h(client, getattr(c, who))
        )
        assert response.status_code == status, who
    for who, status in (("teacher_x", 403), ("curator_a", 403), ("rector", 200)):
        response = await client.get("/grades/chain", headers=await fresh.h(client, getattr(c, who)))
        assert response.status_code == status, who


async def test_grades_of_another_university_never_show(
    client: httpx.AsyncClient, world: World
) -> None:
    a, b = world.a, world.b
    assert b is not None
    theirs = await put_class(client, world, "teacher_x", "student_a1", "a1_prog", 44, campus=b)
    assert theirs.status_code == 200
    admin = await world.h(client, a.admin)
    listed = await client.get("/grades", headers=admin)
    assert all(g["id"] != theirs.json()["id"] for g in listed.json())
    history = await client.get(f"/grades/{theirs.json()['id']}/history", headers=admin)
    assert history.status_code == 404


async def test_a_lesson_with_grades_is_not_deleted(client: httpx.AsyncClient, fresh: World) -> None:
    c = fresh.a
    assert (await put_class(client, fresh, "teacher_x", "student_a1", "a1_prog", 5)).is_success
    response = await client.delete(
        f"/structure/lessons/{c.lesson_a1_prog}", headers=await fresh.h(client, c.admin)
    )
    assert response.status_code == 409
    assert response.json()["code"] == "lesson_has_grades"


# --- the database holds the line --------------------------------------------------------


async def _grade_with_event(client: httpx.AsyncClient, world: World) -> uuid.UUID:
    response = await put_class(client, world, "teacher_x", "student_a1", "a1_prog", 70)
    assert response.status_code == 200, response.text
    return uuid.UUID(response.json()["id"])


async def _fails(engine: AsyncEngine, university_id: uuid.UUID, sql: str, **params: Any) -> str:
    """Run `sql` as the app role in one transaction; return the database error."""

    async def run() -> None:
        async with engine.begin() as conn:
            await set_tenant(conn, university_id)
            await conn.execute(text(sql), params)

    with pytest.raises(DBAPIError) as caught:
        await run()
    return str(caught.value)


async def test_the_app_role_cannot_rewrite_or_delete_the_log(
    client: httpx.AsyncClient, fresh: World, app_engine: AsyncEngine
) -> None:
    c = fresh.a
    grade = await _grade_with_event(client, fresh)
    u = c.university_id
    for sql in (
        "UPDATE grade_events SET new_points = 100",
        "DELETE FROM grade_events",
        "DELETE FROM grades",
    ):
        assert "permission denied" in await _fails(app_engine, u, sql)
    # A grade changed without an event of the same transaction is refused at commit.
    assert "without an audit event" in await _fails(
        app_engine, u, "UPDATE grades SET points = 99 WHERE id = :g", g=grade
    )
    # The key of a grade never moves to another student or date.
    assert "cannot change" in await _fails(
        app_engine,
        u,
        "UPDATE grades SET student_id = :s WHERE id = :g",
        s=c.student_a1b.id,
        g=grade,
    )
    events = await grade_events(app_engine, u)
    assert [e["new_points"] for e in events] == [70]


async def test_tampering_by_the_owner_is_detected(
    client: httpx.AsyncClient, fresh: World, owner_engine: AsyncEngine
) -> None:
    c = fresh.a
    grade = await _grade_with_event(client, fresh)
    assert (await put_class(client, fresh, "teacher_x", "student_a1", "a1_prog", 71)).is_success
    admin = await fresh.h(client, c.admin)

    # Someone with owner rights edits the first event in place.
    async with owner_engine.begin() as conn:
        await set_tenant(conn, c.university_id)
        await conn.execute(text("UPDATE grade_events SET new_points = 100 WHERE seq = 1"))
    chain = (await client.get("/grades/chain", headers=admin)).json()
    assert chain["ok"] is False
    assert chain["first_broken_seq"] == 1
    history = (await client.get(f"/grades/{grade}/history", headers=admin)).json()
    assert history["intact"] is False

    # ...or switches the trigger off and changes the grade itself.
    async with owner_engine.begin() as conn:
        await set_tenant(conn, c.university_id)
        await conn.execute(text("ALTER TABLE grades DISABLE TRIGGER grades_require_event"))
        await conn.execute(text("UPDATE grades SET points = 12 WHERE id = :g"), {"g": grade})
        await conn.execute(text("ALTER TABLE grades ENABLE TRIGGER grades_require_event"))
    chain = (await client.get("/grades/chain", headers=admin)).json()
    assert chain["unlogged_grades"] == 1


async def test_unlogged_grades_are_counted_per_university(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine
) -> None:
    """A grade counts when its latest event differs from it or it has no event at all."""
    world = await make_world(app_engine, owner_engine, second=True)
    a, b = world.a, world.b
    assert b is not None

    async def grade(student: str, points: int, *, campus: Campus = a) -> uuid.UUID:
        teacher, lesson = ("teacher_x", "a1_prog") if campus is a else ("teacher_z", "b1_econ")
        response = await put_class(client, world, teacher, student, lesson, points, campus=campus)
        assert response.status_code == 200, response.text
        return uuid.UUID(response.json()["id"])

    async def unlogged(campus: Campus) -> int:
        response = await client.get("/grades/chain", headers=await world.h(client, campus.admin))
        assert response.status_code == 200, response.text
        return int(response.json()["unlogged_grades"])

    # Logged: two events, the latest matches the points.
    normal = await grade("student_a1", 70)
    assert await grade("student_a1", 75) == normal
    drifted = await grade("student_a1b", 60)
    other = await grade("student_b1", 50, campus=b)
    assert (await unlogged(a), await unlogged(b)) == (0, 0)

    # The owner switches the trigger off: one grade drifts from its last event, one more
    # grade appears without any event, and university B gets a drifted grade of its own.
    async with owner_engine.begin() as conn:
        await conn.execute(text("ALTER TABLE grades DISABLE TRIGGER grades_require_event"))
        await set_tenant(conn, a.university_id)
        await conn.execute(text("UPDATE grades SET points = 12 WHERE id = :g"), {"g": drifted})
        await conn.execute(
            text(
                "INSERT INTO grades (university_id, student_id, group_id, term_id, subject_id,"
                " kind, lesson_id, held_on, points)"
                " SELECT university_id, student_id, group_id, term_id, subject_id, kind,"
                " lesson_id, held_on - 7, 40 FROM grades WHERE id = :g"
            ),
            {"g": normal},
        )
        await set_tenant(conn, b.university_id)
        await conn.execute(text("UPDATE grades SET points = 13 WHERE id = :g"), {"g": other})
        await conn.execute(text("ALTER TABLE grades ENABLE TRIGGER grades_require_event"))

    assert (await unlogged(a), await unlogged(b)) == (2, 1)
