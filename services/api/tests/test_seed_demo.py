"""`seed-demo` (DEMO-B1) against real Postgres: idempotent, usable, not for production."""

import re
import uuid
from collections.abc import AsyncIterator
from datetime import date

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.auth.realm import transaction
from app.demo import data, fixture
from app.demo import grades as demo_grades
from app.demo.seed import NotAllowedHere, report, seed_demo
from app.grades import chain
from app.main import create_app
from app.security import ratelimit
from app.settings import get_settings
from tests.auth_helpers import Account, bearer, client_for, sign_in
from tests.conftest import Tenants


@pytest.fixture
async def client(database: object, reset_app_singletons: None) -> AsyncIterator[httpx.AsyncClient]:
    await ratelimit.get_redis().flushdb()
    application: FastAPI = create_app()
    async for c in client_for(application):
        yield c
    await ratelimit.get_redis().flushdb()


async def _count(engine: AsyncEngine, university_id: uuid.UUID, table: str) -> int:
    async with engine.begin() as conn:
        await conn.execute(
            text("SELECT set_config('app.university_id', :u, true)"), {"u": str(university_id)}
        )
        return int((await conn.execute(text(f"SELECT count(*) FROM {table}"))).scalar_one())


def _secret(uri: str | None) -> str:
    assert uri is not None
    match = re.search(r"secret=([A-Z2-7]+)", uri)
    assert match is not None
    return match.group(1)


async def test_seed_demo_is_idempotent_and_signs_in(
    client: httpx.AsyncClient, app_engine: AsyncEngine, tenants: Tenants
) -> None:
    await seed_demo()  # the first run in this database may or may not create it
    again = await seed_demo()
    assert not again.university_created
    assert again.password is None
    assert again.accounts == []
    assert all(c.created == c.updated == 0 for c in again.counts.values()), again.counts
    assert "no new accounts" in report(again)

    university = again.university_id
    assert await _count(app_engine, university, "group_members") == 60
    assert await _count(app_engine, university, "lessons") == 45
    assert await _count(app_engine, tenants.a, "lessons") == 0  # nothing leaks elsewhere

    fresh = await seed_demo(reset_credentials=True)
    assert fresh.password is not None
    by_login = {a.login: a for a in fresh.accounts}
    assert len(by_login) == 6 + 1 + 60 + 1  # teachers, curator, students, admin
    text_report = report(fresh)
    assert fresh.password in text_report
    assert "otpauth://" in text_report

    teacher_login = data.SUBJECTS[0][3]
    teacher = Account(
        uuid.uuid4(),
        data.SLUG,
        teacher_login,
        fresh.password,
        _secret(by_login[teacher_login].totp_uri),
    )
    tokens = await sign_in(client, teacher)  # password, then TOTP; no forced change
    lessons = await client.get("/structure/lessons", headers=bearer(tokens))
    assert lessons.status_code == 200
    assert lessons.json()

    # New credentials end the old sessions.
    await seed_demo(reset_credentials=True)
    stale = await client.get("/structure/lessons", headers=bearer(tokens))
    assert stale.status_code == 401
    fresh = await seed_demo(reset_credentials=True)
    assert fresh.password is not None
    by_login = {a.login: a for a in fresh.accounts}

    student_login = data.student_login(data.GROUPS[0], 1)
    assert by_login[student_login].totp_uri is None
    student = Account(uuid.uuid4(), data.SLUG, student_login, fresh.password)
    student_tokens = await sign_in(client, student)
    me = (await client.get("/auth/me", headers=bearer(student_tokens))).json()
    assert me["full_name"] == data.sheets()["students"][0]["full_name"]
    assert me["university"]["slug"] == data.SLUG
    assert me["university"]["name"] == data.NAME


async def test_seed_demo_refuses_production(
    monkeypatch: pytest.MonkeyPatch, reset_app_singletons: None, database: object
) -> None:
    monkeypatch.setenv("ENVIRONMENT", "production")
    get_settings.cache_clear()
    with pytest.raises(NotAllowedHere):
        await seed_demo()


async def test_seed_demo_grades_go_through_the_audit_chain(
    reset_app_singletons: None, database: object, app_engine: AsyncEngine
) -> None:
    first = await seed_demo(today=date(2026, 11, 29))  # may find them from another test
    again = await seed_demo(today=date(2026, 11, 29))
    assert again.grades_created == 0
    assert "grades: 0 created" in report(again)
    university = again.university_id

    grades = await _count(app_engine, university, "grades")
    assert grades > 1000, grades
    # The web demo's fixture holds exactly the same grades (app/demo/fixture.py).
    exported = fixture.build()
    assert grades == len(exported["class_grades"]) + len(exported["milestone_grades"])
    events = await _count(app_engine, university, "grade_events")
    if first.grades_created:  # a clean database: one event per seeded grade
        assert events == grades == first.grades_created

    async with app_engine.begin() as conn:
        await conn.execute(
            text("SELECT set_config('app.university_id', :u, true)"), {"u": str(university)}
        )
        rows = (
            await conn.execute(
                text(
                    "SELECT g.kind, g.held_on, l.lesson_type, e.user_agent, e.actor_id,"
                    "  e.actor_role, l.teacher_id"
                    " FROM grades g JOIN grade_events e ON e.grade_id = g.id"
                    " LEFT JOIN lessons l ON l.id = g.lesson_id"
                )
            )
        ).all()
    kinds = {r.kind for r in rows}
    assert kinds == {"class", "midterm1"}
    for r in rows:
        assert r.user_agent == "seed-demo"
        assert r.actor_role == "teacher"
        if r.kind == "class":
            assert r.lesson_type in {"practice", "lab"}
            assert r.held_on <= demo_grades.GRADES_UNTIL
            assert r.actor_id == r.teacher_id  # the teacher of that class

    async with transaction(university) as db:
        check = await chain.verify(db, university)
    assert check.ok, check
    assert check.unlogged_grades == 0
