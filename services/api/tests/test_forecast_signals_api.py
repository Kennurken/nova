"""DF9 against real Postgres: the student's forecast and the staff's signal, and who may
read them. The arithmetic is covered in tests/test_final_and_signals_rules.py."""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine

from app.main import create_app
from app.security import ratelimit
from tests.auth_helpers import client_for
from tests.test_ratings_api import grade
from tests.test_structure_api import World, make_world


@pytest.fixture
async def world(app_engine: AsyncEngine, owner_engine: AsyncEngine) -> World:
    return await make_world(app_engine, owner_engine, second=True)


@pytest.fixture
async def app(database: object, reset_app_singletons: None) -> AsyncIterator[FastAPI]:
    await ratelimit.get_redis().flushdb()
    yield create_app()
    await ratelimit.get_redis().flushdb()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async for c in client_for(app):
        yield c


async def forecast(
    client: httpx.AsyncClient, world: World, who: str, term: uuid.UUID | None = None
) -> httpx.Response:
    return await client.get(
        "/students/me/forecast",
        params={"term_id": str(term or world.a.term)},
        headers=await world.h(client, getattr(world.a, who)),
    )


async def signals(
    client: httpx.AsyncClient, world: World, who: str, group: uuid.UUID
) -> httpx.Response:
    return await client.get(
        f"/ratings/groups/{group}/signals",
        params={"term_id": str(world.a.term)},
        headers=await world.h(client, getattr(world.a, who)),
    )


def _subject(body: dict[str, Any], subject_id: uuid.UUID) -> dict[str, Any]:
    subjects: list[dict[str, Any]] = body["subjects"]
    return next(s for s in subjects if s["subject_id"] == str(subject_id))


async def test_forecast_follows_the_ruling(client: httpx.AsyncClient, world: World) -> None:
    c = world.a
    await grade(client, world, "student_a1", (70, 80))  # midterms only, no exam yet
    response = await forecast(client, world, "student_a1")
    assert response.status_code == 200, response.text
    body = response.json()
    scale = body["scale"]
    assert (scale["admission_weight"], scale["exam_weight"], scale["pass_mark"]) == (0.6, 0.4, 50)
    assert scale["letters"][0] == {"letter": "A", "from_score": 95}
    prog = _subject(body, c.subj_prog)
    assert (prog["midterm1"], prog["midterm2"], prog["admission"]) == (70, 80, 75.0)
    assert (prog["admitted"], prog["exam"], prog["final"], prog["letter"]) == (
        True,
        None,
        None,
        None,
    )
    needed = {n["letter"]: n["exam"] for n in prog["needed"]}
    assert needed["B"] == 88  # 45 + 0.4 * 88 = 80.2
    assert needed["A"] is None  # 45 + 40 = 85 at most

    await grade(client, world, "student_a1", (70, 80, 90))
    prog = _subject((await forecast(client, world, "student_a1")).json(), c.subj_prog)
    assert (prog["exam"], prog["final"], prog["letter"]) == (90, 81.0, "B")


async def test_forecast_is_my_own_and_students_only(
    client: httpx.AsyncClient, world: World
) -> None:
    c = world.a
    await grade(client, world, "student_a1", (70, 80, 90))
    # A classmate sees the same subjects but none of student_a1's points.
    prog = _subject((await forecast(client, world, "student_a1b")).json(), c.subj_prog)
    assert (prog["midterm1"], prog["midterm2"], prog["exam"]) == (None, None, None)
    assert prog["needed"] == []
    for who in ("teacher_x", "curator_a", "dean_a", "admin"):
        assert (await forecast(client, world, who)).status_code == 403, who
    assert world.b is not None
    for term in (uuid.uuid4(), world.b.term):
        assert (await forecast(client, world, "student_a1", term)).status_code == 404


async def test_signals_for_the_staff_of_the_group(client: httpx.AsyncClient, world: World) -> None:
    c = world.a
    for who in ("teacher_x", "curator_a", "dean_a", "rector", "admin"):
        response = await signals(client, world, who, c.group_a1)
        assert response.status_code == 200, (who, response.text)
        body = response.json()
        assert (body["recent_days"], body["min_grades"], body["drop_at_least"]) == (28, 3, 10)
        assert body["entries"] == []  # milestones only in this campus: no class trend
    # Students of the group and of another group: the role is refused before any row.
    for who in ("student_a1", "student_a1b", "student_a2"):
        assert (await signals(client, world, who, c.group_a1)).status_code == 403, who
    for who in ("teacher_z", "curator_b", "dean_b"):
        assert (await signals(client, world, who, c.group_a1)).status_code == 404, who
    assert world.b is not None
    assert (await signals(client, world, "admin", world.b.group_a1)).status_code == 404
