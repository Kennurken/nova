"""DF11 against real Postgres: the forgery drill leaves the real chain intact, mass
corrections are highlighted, and only the rectorate and the admin of the same university
reach either. The rules themselves are in tests/test_grade_trust_rules.py."""

from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine

from app.main import create_app
from app.security import ratelimit
from tests.auth_helpers import client_for
from tests.test_ratings_api import grade, grade_all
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


async def drill(
    client: httpx.AsyncClient, world: World, who: str, body: dict[str, Any], campus: str = "a"
) -> httpx.Response:
    c = getattr(world, campus)
    return await client.post(
        "/grades/chain/drill", json=body, headers=await world.h(client, getattr(c, who))
    )


async def anomalies(
    client: httpx.AsyncClient, world: World, who: str, campus: str = "a"
) -> httpx.Response:
    c = getattr(world, campus)
    return await client.get("/grades/anomalies", headers=await world.h(client, getattr(c, who)))


async def chain_ok(client: httpx.AsyncClient, world: World) -> dict[str, Any]:
    response = await client.get("/grades/chain", headers=await world.h(client, world.a.rector))
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


@pytest.mark.parametrize(
    ("attack", "caught_by", "broken_seq"),
    [
        ("grade", "grade_mismatch", None),
        ("event", "hash", 2),
        ("event_rehash", "link", 3),
        ("rewrite_tail", "tip", None),
    ],
)
async def test_the_drill_catches_every_forger_and_changes_nothing(
    client: httpx.AsyncClient,
    world: World,
    attack: str,
    caught_by: str,
    broken_seq: int | None,
) -> None:
    await grade_all(client, world)
    before = await chain_ok(client, world)
    assert before["ok"]

    response = await drill(client, world, "rector", {"seq": 2, "attack": attack, "points": 3})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["detected"] is True
    assert body["caught_by"] == caught_by
    assert body["first_broken_seq"] == broken_seq
    assert body["points_after"] == 3
    assert body["checked_events"] == before["events"] - 1
    assert body["tip"]["seq"] == before["events"]
    assert body["tip"]["matches"] is (attack != "rewrite_tail")

    assert await chain_ok(client, world) == before


async def test_the_admin_may_drill_and_nobody_else(client: httpx.AsyncClient, world: World) -> None:
    await grade_all(client, world)
    body = {"seq": 1, "attack": "event"}
    assert (await drill(client, world, "admin", body)).status_code == 200
    for who in ("dean_a", "curator_a", "teacher_x", "student_a1"):
        assert (await drill(client, world, who, body)).status_code == 403, who


async def test_no_such_event_and_nothing_to_forge(client: httpx.AsyncClient, world: World) -> None:
    await grade_all(client, world)
    assert (
        await drill(client, world, "rector", {"seq": 10_000, "attack": "event"})
    ).status_code == 404
    # The other university has no events: university A's chain is not reachable from B.
    assert (
        await drill(client, world, "rector", {"seq": 1, "attack": "event"}, campus="b")
    ).status_code == 404
    first = (await drill(client, world, "rector", {"seq": 1, "attack": "event"})).json()
    same = {"seq": 1, "attack": "event", "points": first["points_before"]}
    response = await drill(client, world, "rector", same)
    assert response.status_code == 422
    assert response.json()["code"] == "nothing_to_forge"
    bad = {"seq": 1, "attack": "event", "points": 101}
    assert (await drill(client, world, "rector", bad)).status_code == 422


async def test_a_mass_correction_is_highlighted_for_the_rectorate(
    client: httpx.AsyncClient, world: World
) -> None:
    await grade(client, world, "student_a1")  # first entries: never a burst
    assert (await anomalies(client, world, "rector")).json() == []

    for step in range(10):
        await grade(client, world, "student_a1", (40 + step,))  # 10 corrections of midterm1

    response = await anomalies(client, world, "rector")
    assert response.status_code == 200, response.text
    (burst,) = response.json()
    assert burst["actor_id"] == str(world.a.teacher_x.id)
    assert burst["actor_role"] == "teacher"
    assert burst["changes"] == 10
    assert (burst["students"], burst["groups"]) == (1, 1)
    assert len(burst["seqs"]) == 10

    assert (await anomalies(client, world, "admin")).status_code == 200
    assert (await anomalies(client, world, "rector", campus="b")).json() == []
    for who in ("dean_a", "teacher_x", "student_a1"):
        assert (await anomalies(client, world, who)).status_code == 403, who
