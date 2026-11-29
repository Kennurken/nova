"""`seed-demo` (DEMO-B1) against real Postgres: idempotent, usable, not for production."""

import re
import uuid
from collections.abc import AsyncIterator

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.demo import data
from app.demo.seed import NotAllowedHere, report, seed_demo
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
    await sign_in(client, student)


async def test_seed_demo_refuses_production(
    monkeypatch: pytest.MonkeyPatch, reset_app_singletons: None, database: object
) -> None:
    monkeypatch.setenv("ENVIRONMENT", "production")
    get_settings.cache_clear()
    with pytest.raises(NotAllowedHere):
        await seed_demo()
