"""Floor plans (B6) against real Postgres: who reads, who draws, revisions and checks.

Campus: `tests/structure_helpers.py`, plus rooms 102 and 201 in the main building and
an annex with room A-1 (`Extra`). The contract is `docs/plans/U5.md`; the demo mock
`apps/web/src/demo/floorPlans.ts` answers the same way.
"""

import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.main import create_app
from app.security import ratelimit
from app.structure.floor_plans import SHAPES_MAX
from tests.auth_helpers import client_for
from tests.conftest import insert_building
from tests.structure_helpers import insert, set_tenant
from tests.test_structure_api import World, make_world

Json = dict[str, Any]


@dataclass(frozen=True)
class Extra:
    room_102: uuid.UUID
    room_201: uuid.UUID
    annex: uuid.UUID
    annex_room: uuid.UUID


@pytest.fixture
async def world(app_engine: AsyncEngine, owner_engine: AsyncEngine) -> World:
    return await make_world(app_engine, owner_engine, second=True)


@pytest.fixture
async def extra(app_engine: AsyncEngine, world: World) -> Extra:
    c = world.a
    annex = await insert_building(app_engine, c.university_id, "Annex")
    async with app_engine.begin() as conn:
        await set_tenant(conn, c.university_id)
        return Extra(
            room_102=await insert(conn, "rooms", building_id=c.building, name="102"),
            room_201=await insert(conn, "rooms", building_id=c.building, name="201"),
            annex=annex,
            annex_room=await insert(conn, "rooms", building_id=annex, name="A-1"),
        )


@pytest.fixture
async def app(database: object, reset_app_singletons: None) -> AsyncIterator[FastAPI]:
    await ratelimit.get_redis().flushdb()
    yield create_app()
    await ratelimit.get_redis().flushdb()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async for c in client_for(app):
        yield c


def shape(sid: str, kind: str = "room", room: uuid.UUID | None = None, **over: Any) -> Json:
    return {
        "id": sid,
        "kind": kind,
        "x": 0,
        "y": 0,
        "w": 90,
        "h": 70,
        "room_id": None if room is None else str(room),
        "label": None,
    } | over


def body(*shapes: Json, revision: int = 0, width: int = 500, height: int = 300) -> Json:
    return {"width": width, "height": height, "shapes": list(shapes), "revision": revision}


def plans_path(building: uuid.UUID) -> str:
    return f"/structure/floor-plans?building_id={building}"


async def put(
    client: httpx.AsyncClient,
    headers: dict[str, str],
    building: uuid.UUID,
    floor: int,
    payload: Json,
) -> httpx.Response:
    return await client.put(
        f"/structure/floor-plans/{building}/{floor}", headers=headers, json=payload
    )


async def events(engine: AsyncEngine, university_id: uuid.UUID) -> list[dict[str, Any]]:
    async with engine.begin() as conn:
        await set_tenant(conn, university_id)
        rows = await conn.execute(
            text(
                "SELECT actor_id, actor_kind, details FROM auth_events"
                " WHERE event = 'floor_plan_saved' ORDER BY occurred_at"
            )
        )
        return [dict(r) for r in rows.mappings()]


# --- reading ---------------------------------------------------------------------------


async def test_everyone_reads_and_floors_without_a_plan_are_absent(
    client: httpx.AsyncClient, world: World, extra: Extra
) -> None:
    c = world.a
    for who in (c.student_a1, c.teacher_x, c.rector, c.admin):
        response = await client.get(plans_path(c.building), headers=await world.h(client, who))
        assert response.status_code == 200
        assert response.json() == []

    admin = await world.h(client, c.admin)
    saved = await put(client, admin, c.building, 2, body(shape("r", room=extra.room_201)))
    assert saved.status_code == 200
    plans = (
        await client.get(plans_path(c.building), headers=await world.h(client, c.student_a1))
    ).json()
    assert [p["floor"] for p in plans] == [2]
    stamp = "updated_at"  # the same instant; its text may differ in the fraction digits
    assert {k: v for k, v in plans[0].items() if k != stamp} == {
        k: v for k, v in saved.json().items() if k != stamp
    }


async def test_another_universitys_building_is_not_found(
    client: httpx.AsyncClient, world: World
) -> None:
    assert world.b is not None
    for who in (world.b.admin, world.b.student_b1):
        headers = await world.h(client, who)
        response = await client.get(plans_path(world.a.building), headers=headers)
        assert response.status_code == 404
        assert response.json()["code"] == "not_found"
    admin_b = await world.h(client, world.b.admin)
    response = await put(client, admin_b, world.a.building, 1, body())
    assert response.status_code == 404
    unknown = await client.get(plans_path(uuid.uuid4()), headers=admin_b)
    assert unknown.status_code == 404


async def test_no_token_is_unauthenticated(client: httpx.AsyncClient, world: World) -> None:
    assert (await client.get(plans_path(world.a.building))).status_code == 401
    response = await client.put(f"/structure/floor-plans/{world.a.building}/1", json=body())
    assert response.status_code == 401


# --- saving ----------------------------------------------------------------------------


async def test_admin_saves_and_revisions_grow(
    client: httpx.AsyncClient, world: World, extra: Extra, app_engine: AsyncEngine
) -> None:
    c = world.a
    admin = await world.h(client, c.admin)
    first = body(
        shape("hall", "hall", c.room_101, w=190, label="Актовый зал"),
        shape("r102", room=extra.room_102, x=190),
        shape("corr", "corridor", y=90, w=500, h=30),
        shape("lbl", "label", y=200, label="Вход"),
    )
    response = await put(client, admin, c.building, 1, first)
    assert response.status_code == 200
    out = response.json()
    assert out["revision"] == 1
    assert out["building_id"] == str(c.building)
    assert out["floor"] == 1
    assert (out["width"], out["height"]) == (500, 300)
    assert out["shapes"] == first["shapes"]
    assert out["updated_at"]

    second = body(shape("r102", room=extra.room_102), revision=1, width=400)
    response = await put(client, admin, c.building, 1, second)
    assert response.status_code == 200
    assert response.json()["revision"] == 2
    assert response.json()["shapes"] == second["shapes"]
    third = await put(client, admin, c.building, 1, body(revision=2))
    assert third.json()["revision"] == 3
    assert third.json()["shapes"] == []

    # Basement floors are floors too.
    assert (await put(client, admin, c.building, -1, body())).json()["revision"] == 1

    saved = await events(app_engine, c.university_id)
    assert [e["details"]["revision"] for e in saved] == [1, 2, 3, 1]
    assert saved[0]["actor_id"] == c.admin.id
    assert saved[0]["actor_kind"] == "user"
    assert saved[0]["details"] == {
        "building_id": str(c.building),
        "floor": 1,
        "revision": 1,
        "shapes": 4,
    }


@pytest.mark.parametrize("who", ["rector", "dean_a", "curator_a", "teacher_x", "student_a1"])
async def test_only_the_admin_draws(client: httpx.AsyncClient, world: World, who: str) -> None:
    headers = await world.h(client, getattr(world.a, who))
    response = await put(client, headers, world.a.building, 1, body())
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden"


async def test_stale_revision_is_a_conflict(
    client: httpx.AsyncClient, world: World, app_engine: AsyncEngine
) -> None:
    c = world.a
    admin = await world.h(client, c.admin)
    # A floor without a plan is at revision 0.
    response = await put(client, admin, c.building, 1, body(revision=1))
    assert response.status_code == 409
    assert response.json()["code"] == "conflict"
    assert (await put(client, admin, c.building, 1, body())).status_code == 200
    for stale in (0, 2):
        response = await put(client, admin, c.building, 1, body(revision=stale))
        assert response.status_code == 409
        assert response.json()["code"] == "conflict"
    assert (await put(client, admin, c.building, 1, body(revision=1))).json()["revision"] == 2
    assert len(await events(app_engine, c.university_id)) == 2


def _invalid_bodies(world: World, extra: Extra) -> dict[str, Json]:
    assert world.b is not None
    return {
        "outside_width": body(shape("a", x=450)),
        "outside_height": body(shape("a", y=250)),
        "negative": body(shape("a", x=-10)),
        "zero_size": body(shape("a", w=0)),
        "fractional": body(shape("a", x=1.5)),
        "room_of_other_building": body(shape("a", room=extra.annex_room)),
        "room_of_other_university": body(shape("a", room=world.b.room_101)),
        "unknown_room": body(shape("a", room=uuid.uuid4())),
        "room_on_corridor": body(shape("a", "corridor", world.a.room_101)),
        "room_on_label": body(shape("a", "label", world.a.room_101)),
        "room_twice": body(
            shape("a", room=world.a.room_101), shape("b", "hall", world.a.room_101, x=100)
        ),
        "same_shape_id": body(shape("a"), shape("a", x=100)),
        "extra_field": body(shape("a", colour="red")),
        "unknown_kind": body(shape("a", "pool")),
        "long_label": body(shape("a", "label", label="x" * 121)),
        "too_many": body(*(shape(f"s{i}", w=1, h=1) for i in range(SHAPES_MAX + 1))),
        "extra_top_level": body() | {"floor": 1},
    }


INVALID = (
    "outside_width",
    "outside_height",
    "negative",
    "zero_size",
    "fractional",
    "room_of_other_building",
    "room_of_other_university",
    "unknown_room",
    "room_on_corridor",
    "room_on_label",
    "room_twice",
    "same_shape_id",
    "extra_field",
    "unknown_kind",
    "long_label",
    "too_many",
    "extra_top_level",
)


# The ones below `plan_problem` (floor_plans.py) catches get its specific code; everything
# else is a pydantic-level rejection, caught before `plan_problem` ever sees the body.
_PLAN_PROBLEM_CODES = {
    "outside_width": "shape_outside_plan",
    "outside_height": "shape_outside_plan",
    "room_of_other_building": "shape_wrong_room",
    "room_of_other_university": "shape_wrong_room",
    "unknown_room": "shape_wrong_room",
    "room_on_corridor": "shape_wrong_room",
    "room_on_label": "shape_wrong_room",
    "room_twice": "room_duplicated_here",
    "same_shape_id": "duplicate_shape_id",
}


@pytest.mark.parametrize("case", INVALID)
async def test_invalid_plans_are_refused(
    client: httpx.AsyncClient, world: World, extra: Extra, app_engine: AsyncEngine, case: str
) -> None:
    c = world.a
    admin = await world.h(client, c.admin)
    response = await put(client, admin, c.building, 1, _invalid_bodies(world, extra)[case])
    assert response.status_code == 422, response.text
    assert response.json()["code"] == _PLAN_PROBLEM_CODES.get(case, "validation_error")
    # Nothing stored, nothing audited.
    assert (await client.get(plans_path(c.building), headers=admin)).json() == []
    assert await events(app_engine, c.university_id) == []


async def test_a_room_stands_once_in_the_whole_building(
    client: httpx.AsyncClient, world: World, extra: Extra
) -> None:
    c = world.a
    admin = await world.h(client, c.admin)
    assert (await put(client, admin, c.building, 1, body(shape("a", room=c.room_101)))).is_success
    response = await put(client, admin, c.building, 2, body(shape("b", room=c.room_101)))
    assert response.status_code == 422
    assert response.json()["code"] == "room_placed_on_another_floor"
    # Moving it is fine: take it off floor 1 first, then place it on floor 2.
    assert (await put(client, admin, c.building, 1, body(revision=1))).is_success
    response = await put(client, admin, c.building, 2, body(shape("b", room=c.room_101)))
    assert response.status_code == 200
    # Re-saving the floor that holds it is not a duplicate of itself.
    again = await put(client, admin, c.building, 2, body(shape("b", room=c.room_101), revision=1))
    assert again.json()["revision"] == 2
    # Another building's plans do not count: the annex has its own rooms.
    annex = await put(client, admin, extra.annex, 2, body(shape("x", room=extra.annex_room)))
    assert annex.status_code == 200


async def test_plans_of_two_universities_do_not_mix(
    client: httpx.AsyncClient, world: World
) -> None:
    assert world.b is not None
    a, b = world.a, world.b
    admin_a = await world.h(client, a.admin)
    admin_b = await world.h(client, b.admin)
    assert (await put(client, admin_a, a.building, 1, body(shape("a", room=a.room_101)))).is_success
    # Same floor number in B starts from revision 0 and may use B's own room 101.
    response = await put(client, admin_b, b.building, 1, body(shape("b", room=b.room_101)))
    assert response.status_code == 200
    assert response.json()["revision"] == 1
    plans_b = (await client.get(plans_path(b.building), headers=admin_b)).json()
    assert [p["shapes"][0]["id"] for p in plans_b] == ["b"]


async def test_deleting_a_room_unlinks_it_from_its_stored_floor_plan(
    client: httpx.AsyncClient, world: World, extra: Extra
) -> None:
    """The shape stays put and keeps its id; only the room link drops, so a later save
    of that floor (with a stale `room_id` still in it) does not fail on a ghost room."""
    c = world.a
    admin = await world.h(client, c.admin)
    saved = await put(client, admin, c.building, 1, body(shape("a", room=c.room_101)))
    assert saved.is_success

    removed = await client.delete(f"/structure/rooms/{c.room_101}", headers=admin)
    assert removed.status_code == 204

    plans = (await client.get(plans_path(c.building), headers=admin)).json()
    plan = next(p for p in plans if p["floor"] == 1)
    assert plan["shapes"] == [
        {
            "id": "a",
            "kind": "room",
            "x": 0,
            "y": 0,
            "w": 90,
            "h": 70,
            "room_id": None,
            "label": None,
        }
    ]
    assert plan["revision"] == 2  # bumped past the save that still had the room linked

    # Saving the floor again from a stale draft (the old room_id still in it) is a plain
    # revision conflict now, not the "room of another building" error the dead id would
    # otherwise cause.
    stale = await put(client, admin, c.building, 1, body(shape("a", room=c.room_101), revision=1))
    assert stale.status_code == 409
