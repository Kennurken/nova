"""The cosmetics shop (DF7) against real Postgres.

Campus: `tests/structure_helpers.py`. Points come from class grades given through the
grades API, so every grade has its audit event: student_a1 gets PROG class grades from
teacher_x on Mondays of the fall term. Scale (`app/shop/rules.py`): 90+ gives 3 points,
75+ gives 2, 50+ gives 1, below 50 nothing. The cheapest items cost 10.
"""

import asyncio
import uuid
from collections.abc import AsyncIterator, Sequence
from datetime import date, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.main import create_app
from app.security import ratelimit
from tests.auth_helpers import client_for, make_user
from tests.structure_helpers import Campus, insert, set_tenant
from tests.test_structure_api import World, make_world

LAST_MONDAY = date(2026, 11, 23)  # a PROG class of CS-21; earlier Mondays go back weekly
TEN_POINTS = (95, 95, 95, 50)  # 3 + 3 + 3 + 1

Json = dict[str, Any]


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


async def give(
    client: httpx.AsyncClient,
    world: World,
    points: Sequence[int],
    *,
    student: str = "student_a1",
    campus: Campus | None = None,
) -> None:
    """Class grades for PROG on consecutive Mondays back from `LAST_MONDAY`. Giving the
    same list again with other points corrects the same grades."""
    c = campus or world.a
    headers = await world.h(client, c.teacher_x)
    for week, value in enumerate(points):
        response = await client.put(
            f"/grades/{getattr(c, student).id}/lessons/{c.lesson_a1_prog}",
            json={"held_on": (LAST_MONDAY - timedelta(weeks=week)).isoformat(), "points": value},
            headers=headers,
        )
        assert response.status_code == 200, response.text


async def shop(client: httpx.AsyncClient, world: World, who: str = "student_a1") -> Json:
    response = await client.get("/shop", headers=await world.h(client, getattr(world.a, who)))
    assert response.status_code == 200, response.text
    body: Json = response.json()
    return body


async def buy(
    client: httpx.AsyncClient, world: World, item_id: str, who: str = "student_a1"
) -> httpx.Response:
    return await client.post(
        "/shop/purchases",
        json={"item_id": item_id},
        headers=await world.h(client, getattr(world.a, who)),
    )


async def wear(
    client: httpx.AsyncClient, world: World, kind: str, item_id: str | None
) -> httpx.Response:
    return await client.put(
        "/shop/equipped",
        json={"kind": kind, "item_id": item_id},
        headers=await world.h(client, world.a.student_a1),
    )


def owned(state: Json) -> list[str]:
    return [item["id"] for item in state["items"] if item["owned"]]


async def purchases(engine: AsyncEngine, university_id: uuid.UUID) -> int:
    async with engine.connect() as conn:
        await set_tenant(conn, university_id)
        return int(await conn.scalar(text("SELECT count(*) FROM shop_purchases")) or 0)


# --- points -----------------------------------------------------------------------------


async def test_points_come_from_class_grades(client: httpx.AsyncClient, world: World) -> None:
    empty = await shop(client, world)
    assert (empty["balance"], empty["earned"], empty["spent"]) == (0, 0, 0)
    assert empty["equipped"] == {"theme": None, "frame": None, "portfolio": None}
    assert len(empty["items"]) == 12
    assert set(empty["items"][0]) == {"id", "kind", "price", "owned"}
    assert owned(empty) == []

    await give(client, world, (95, 80, 60, 40))
    # A midterm is not a class grade and earns nothing.
    midterm = await client.put(
        f"/grades/{world.a.student_a1.id}/subjects/{world.a.subj_prog}/midterm1",
        json={"term_id": str(world.a.term), "points": 100},
        headers=await world.h(client, world.a.teacher_x),
    )
    assert midterm.status_code == 200, midterm.text
    state = await shop(client, world)
    assert (state["balance"], state["earned"], state["spent"]) == (6, 6, 0)
    # A classmate's grades are not mine.
    other = await shop(client, world, "student_a1b")
    assert other["earned"] == 0


# --- buying -----------------------------------------------------------------------------


async def test_buy_repeat_and_not_enough(client: httpx.AsyncClient, world: World) -> None:
    await give(client, world, TEN_POINTS)
    bought = await buy(client, world, "theme.midnight")
    assert bought.status_code == 201, bought.text
    state = bought.json()
    assert (state["balance"], state["earned"], state["spent"]) == (0, 10, 10)
    assert owned(state) == ["theme.midnight"]

    again = await buy(client, world, "theme.midnight")
    assert (again.status_code, again.json()["code"]) == (409, "already_owned")
    poor = await buy(client, world, "frame.simple")
    assert (poor.status_code, poor.json()["code"]) == (409, "not_enough_points")
    unknown = await buy(client, world, "theme.unknown")
    assert (unknown.status_code, unknown.json()["code"]) == (422, "item_unknown")
    extra = await client.post(
        "/shop/purchases",
        json={"item_id": "frame.simple", "price": 0},
        headers=await world.h(client, world.a.student_a1),
    )
    assert extra.status_code == 422  # the price is never taken from the client
    assert (await shop(client, world))["spent"] == 10


async def test_two_purchases_race_for_the_last_points(
    client: httpx.AsyncClient, world: World, app_engine: AsyncEngine
) -> None:
    await give(client, world, TEN_POINTS)
    await world.h(client, world.a.student_a1)  # sign in once, before the race
    responses = await asyncio.gather(
        buy(client, world, "theme.midnight"), buy(client, world, "frame.simple")
    )
    assert sorted(r.status_code for r in responses) == [201, 409]
    lost = next(r for r in responses if r.status_code == 409)
    assert lost.json()["code"] == "not_enough_points"
    assert await purchases(app_engine, world.a.university_id) == 1
    assert (await shop(client, world))["balance"] == 0


async def test_the_same_item_twice_at_once(
    client: httpx.AsyncClient, world: World, app_engine: AsyncEngine
) -> None:
    await give(client, world, (95,) * 8)  # 24 points: enough for two items of 10
    await world.h(client, world.a.student_a1)
    responses = await asyncio.gather(*(buy(client, world, "theme.midnight") for _ in range(3)))
    assert sorted(r.status_code for r in responses) == [201, 409, 409]
    assert {r.json()["code"] for r in responses if r.status_code == 409} == {"already_owned"}
    assert await purchases(app_engine, world.a.university_id) == 1
    assert (await shop(client, world))["balance"] == 14


async def test_a_correction_downwards_can_leave_the_balance_below_zero(
    client: httpx.AsyncClient, world: World
) -> None:
    await give(client, world, (95, 95, 95, 95))  # 12
    assert (await buy(client, world, "frame.simple")).status_code == 201
    await give(client, world, (95, 10, 10, 10))  # corrected through the journal: 3
    state = await shop(client, world)
    assert (state["balance"], state["earned"], state["spent"]) == (-7, 3, 10)
    assert owned(state) == ["frame.simple"]  # what was bought stays
    poor = await buy(client, world, "theme.midnight")
    assert (poor.status_code, poor.json()["code"]) == (409, "not_enough_points")


async def test_a_purchase_does_not_move_the_rating(client: httpx.AsyncClient, world: World) -> None:
    await give(client, world, (95, 95, 95, 95))
    await give(client, world, (60, 70, 80), student="student_a1b")

    async def rating(who: str) -> Json:
        response = await client.get(
            f"/ratings/groups/{world.a.group_a1}",
            params={"term_id": str(world.a.term)},
            headers=await world.h(client, getattr(world.a, who)),
        )
        assert response.status_code == 200, response.text
        body: Json = response.json()
        # What is worn shows in the rating (DSN-117); places and averages must not move.
        for entry in body["entries"]:
            entry.pop("theme")
        return body

    async def journal() -> list[Json]:
        response = await client.get(
            "/grades",
            params={"student_id": str(world.a.student_a1.id)},
            headers=await world.h(client, world.a.teacher_x),
        )
        assert response.status_code == 200, response.text
        rows: list[Json] = response.json()
        return rows

    before = (await rating("teacher_x"), await rating("student_a1"), await journal())
    assert (await buy(client, world, "theme.midnight")).status_code == 201
    assert (await wear(client, world, "theme", "theme.midnight")).status_code == 200
    after = (await rating("teacher_x"), await rating("student_a1"), await journal())
    assert before == after


# --- wearing ----------------------------------------------------------------------------


async def test_wear_only_what_was_bought(client: httpx.AsyncClient, world: World) -> None:
    await give(client, world, (95,) * 8)  # 24
    not_bought = await wear(client, world, "theme", "theme.midnight")
    assert (not_bought.status_code, not_bought.json()["code"]) == (409, "not_owned")
    assert (await buy(client, world, "theme.midnight")).status_code == 201
    assert (await buy(client, world, "frame.simple")).status_code == 201

    wrong = await wear(client, world, "frame", "theme.midnight")
    assert (wrong.status_code, wrong.json()["code"]) == (422, "wrong_kind")
    unknown = await wear(client, world, "theme", "theme.unknown")
    assert (unknown.status_code, unknown.json()["code"]) == (422, "item_unknown")
    bad_kind = await wear(client, world, "hat", None)
    assert bad_kind.status_code == 422

    worn = await wear(client, world, "theme", "theme.midnight")
    assert worn.status_code == 200, worn.text
    assert worn.json()["equipped"] == {"theme": "theme.midnight", "frame": None, "portfolio": None}
    both = (await wear(client, world, "frame", "frame.simple")).json()
    assert both["equipped"] == {
        "theme": "theme.midnight",
        "frame": "frame.simple",
        "portfolio": None,
    }
    off = (await wear(client, world, "theme", None)).json()
    assert off["equipped"] == {"theme": None, "frame": "frame.simple", "portfolio": None}
    assert off["balance"] == 4  # wearing costs nothing
    # Taking off what is not worn is fine.
    assert (await wear(client, world, "portfolio", None)).status_code == 200


async def test_profile_shows_what_is_worn_and_nothing_of_the_wallet(
    client: httpx.AsyncClient, world: World
) -> None:
    await give(client, world, (95,) * 4)
    assert (await buy(client, world, "frame.simple")).status_code == 201
    assert (await wear(client, world, "frame", "frame.simple")).status_code == 200

    me = world.a.student_a1
    for who in ("student_a1", "student_a1b", "teacher_x", "curator_a", "admin"):
        url = "/students/me/profile" if who == "student_a1" else f"/students/{me.id}/profile"
        response = await client.get(url, headers=await world.h(client, getattr(world.a, who)))
        assert response.status_code == 200, (who, response.text)
        body = response.json()
        assert body["cosmetics"] == {"theme": None, "frame": "frame.simple", "portfolio": None}
        assert not {"balance", "earned", "spent", "items"} & set(body), who

    plain = await client.get(
        f"/students/{world.a.student_a1b.id}/profile",
        headers=await world.h(client, world.a.student_a1),
    )
    assert plain.json()["cosmetics"] == {"theme": None, "frame": None, "portfolio": None}
    # Who does not see the student does not see the frame either.
    outsider = await client.get(
        f"/students/{me.id}/profile", headers=await world.h(client, world.a.student_a2)
    )
    assert outsider.status_code == 404


# --- who may use the shop ---------------------------------------------------------------


@pytest.mark.parametrize("who", ["teacher_x", "curator_a", "dean_a", "rector", "admin"])
async def test_staff_have_no_shop(client: httpx.AsyncClient, world: World, who: str) -> None:
    headers = await world.h(client, getattr(world.a, who))
    assert (await client.get("/shop", headers=headers)).status_code == 403
    response = await client.post(
        "/shop/purchases", json={"item_id": "theme.midnight"}, headers=headers
    )
    assert response.status_code == 403
    response = await client.put(
        "/shop/equipped", json={"kind": "theme", "item_id": None}, headers=headers
    )
    assert response.status_code == 403


async def test_a_group_leader_is_a_student(
    client: httpx.AsyncClient, world: World, app_engine: AsyncEngine, owner_engine: AsyncEngine
) -> None:
    leader = await make_user(app_engine, owner_engine, world.a.university_id, "group_leader")
    response = await client.get("/shop", headers=await world.h(client, leader))
    assert response.status_code == 200, response.text
    assert response.json()["balance"] == 0


async def test_unauthenticated(client: httpx.AsyncClient) -> None:
    assert (await client.get("/shop")).status_code == 401


# --- another university -----------------------------------------------------------------


async def test_another_university(
    client: httpx.AsyncClient, world: World, app_engine: AsyncEngine
) -> None:
    b = world.b
    assert b is not None
    await give(client, world, TEN_POINTS)
    assert (await buy(client, world, "theme.midnight")).status_code == 201
    assert (await wear(client, world, "theme", "theme.midnight")).status_code == 200

    # The same campus in university B: its student earns and owns nothing of A's.
    foreign = await client.get("/shop", headers=await world.h(client, b.student_a1))
    assert foreign.status_code == 200
    assert (foreign.json()["earned"], owned(foreign.json())) == (0, [])
    assert foreign.json()["equipped"]["theme"] is None
    # A's student is not found from B, frame or not.
    profile = await client.get(
        f"/students/{world.a.student_a1.id}/profile",
        headers=await world.h(client, b.admin),
    )
    assert profile.status_code == 404
    assert await purchases(app_engine, b.university_id) == 0
    assert await purchases(app_engine, world.a.university_id) == 1

    # Under B's tenant, A's rows can be neither seen nor changed.
    async with app_engine.begin() as conn:
        await set_tenant(conn, b.university_id)
        changed = await conn.execute(text("UPDATE shop_purchases SET price = 1"))
        assert changed.rowcount == 0
        changed = await conn.execute(text("DELETE FROM shop_equipped"))
        assert changed.rowcount == 0
    with pytest.raises(DBAPIError):  # noqa: PT012  # the transaction around it rolls back
        async with app_engine.begin() as conn:
            await set_tenant(conn, b.university_id)
            await insert(
                conn,
                "shop_purchases",
                university_id=world.a.university_id,
                student_id=world.a.student_a1.id,
                kind="frame",
                item_id="frame.gold",
                price=30,
            )
    assert await purchases(app_engine, world.a.university_id) == 1


# --- the database holds the rules too ---------------------------------------------------


async def test_the_database_refuses_what_the_code_refuses(
    app_engine: AsyncEngine, world: World
) -> None:
    a = world.a
    student = a.student_a1.id
    async with app_engine.begin() as conn:
        await set_tenant(conn, a.university_id)
        await insert(
            conn,
            "shop_purchases",
            student_id=student,
            kind="theme",
            item_id="theme.midnight",
            price=10,
        )

    bad_rows: list[tuple[str, dict[str, Any]]] = [
        # A second purchase of the same item.
        (
            "shop_purchases",
            {"student_id": student, "kind": "theme", "item_id": "theme.midnight", "price": 10},
        ),
        # A free item, and an unknown kind.
        (
            "shop_purchases",
            {"student_id": student, "kind": "theme", "item_id": "theme.forest", "price": 0},
        ),
        ("shop_purchases", {"student_id": student, "kind": "hat", "item_id": "x", "price": 10}),
        # Wearing what was not bought, or a bought item as another kind.
        ("shop_equipped", {"student_id": student, "kind": "frame", "item_id": "frame.gold"}),
        ("shop_equipped", {"student_id": student, "kind": "frame", "item_id": "theme.midnight"}),
    ]
    for table, values in bad_rows:
        with pytest.raises(IntegrityError):  # noqa: PT012
            async with app_engine.begin() as conn:
                await set_tenant(conn, a.university_id)
                await insert(conn, table, **values)

    async with app_engine.begin() as conn:
        await set_tenant(conn, a.university_id)
        await insert(
            conn, "shop_equipped", student_id=student, kind="theme", item_id="theme.midnight"
        )
    with pytest.raises(IntegrityError):  # noqa: PT012  # one item per kind
        async with app_engine.begin() as conn:
            await set_tenant(conn, a.university_id)
            await insert(
                conn, "shop_equipped", student_id=student, kind="theme", item_id="theme.midnight"
            )
