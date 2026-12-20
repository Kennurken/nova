"""Room booking (DF2) and free-room suggestions (DF10) against real Postgres.

Campus: `tests/structure_helpers.py`. Room 101 (40 seats) holds lessons on Monday and
Wednesday 09:00-10:30; room 202 (25 seats) is added here and holds none. The grid has
two pairs: 1 is 09:00-10:30, 2 is 10:40-12:10. The clock stands at Monday 14.12.2026,
08:00 in Astana.
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime, time
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.api import bookings
from app.main import create_app
from app.security import ratelimit
from tests.auth_helpers import client_for
from tests.structure_helpers import Campus, insert, set_tenant
from tests.test_structure_api import World, make_world

NOW = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)
MONDAY = "2026-12-21"  # room 101 has a lesson in pair 1
TUESDAY = "2026-12-22"  # room 101 is free


async def _equip(app_engine: AsyncEngine, campus: Campus) -> uuid.UUID:
    async with app_engine.begin() as conn:
        await set_tenant(conn, campus.university_id)
        await conn.execute(
            text("UPDATE rooms SET capacity = 40 WHERE id = :id"), {"id": campus.room_101}
        )
        room_202 = await insert(conn, "rooms", building_id=campus.building, name="202", capacity=25)
        await insert(conn, "pair_slots", number=1, starts_at=time(9, 0), ends_at=time(10, 30))
        await insert(conn, "pair_slots", number=2, starts_at=time(10, 40), ends_at=time(12, 10))
    return room_202


@pytest.fixture
async def world(app_engine: AsyncEngine, owner_engine: AsyncEngine) -> World:
    return await make_world(app_engine, owner_engine, second=True)


@pytest.fixture
async def room_202(app_engine: AsyncEngine, world: World) -> uuid.UUID:
    assert world.b is not None
    await _equip(app_engine, world.b)
    return await _equip(app_engine, world.a)


@pytest.fixture
async def app(
    database: object, reset_app_singletons: None, monkeypatch: pytest.MonkeyPatch
) -> AsyncIterator[FastAPI]:
    monkeypatch.setattr(bookings, "_now", lambda: NOW)
    await ratelimit.get_redis().flushdb()
    yield create_app()
    await ratelimit.get_redis().flushdb()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async for c in client_for(app):
        yield c


async def book(
    client: httpx.AsyncClient, world: World, who: str, room: uuid.UUID, day: str, slot: int = 1
) -> httpx.Response:
    return await client.post(
        "/bookings",
        json={"room_id": str(room), "date": day, "slot": slot, "purpose": "Консультация"},
        headers=await world.h(client, getattr(world.a, who)),
    )


async def day_view(client: httpx.AsyncClient, world: World, who: str, day: str) -> dict[str, Any]:
    response = await client.get(
        "/bookings/day", params={"date": day}, headers=await world.h(client, getattr(world.a, who))
    )
    assert response.status_code == 200, response.text
    return {room["name"]: room for room in response.json()["rooms"]}


async def test_grid(client: httpx.AsyncClient, world: World, room_202: uuid.UUID) -> None:
    response = await client.get(
        "/bookings/slots", headers=await world.h(client, world.a.student_a1)
    )
    assert response.json() == [
        {"number": 1, "starts_at": "09:00", "ends_at": "10:30"},
        {"number": 2, "starts_at": "10:40", "ends_at": "12:10"},
    ]


async def test_book_a_free_slot_and_nobody_else_can(
    client: httpx.AsyncClient, world: World, room_202: uuid.UUID
) -> None:
    first = await book(client, world, "teacher_x", world.a.room_101, TUESDAY)
    assert first.status_code == 201, first.text
    body = first.json()
    assert (body["slot"], body["starts_at"], body["ends_at"], body["mine"]) == (
        1,
        "09:00",
        "10:30",
        True,
    )
    assert body["purpose"] == "Консультация"

    second = await book(client, world, "curator_a", world.a.room_101, TUESDAY)
    assert (second.status_code, second.json()["code"]) == (409, "slot_taken")
    # The next pair of the same room is free.
    assert (await book(client, world, "curator_a", world.a.room_101, TUESDAY, 2)).status_code == 201


async def test_a_lesson_takes_the_slot(
    client: httpx.AsyncClient, world: World, room_202: uuid.UUID
) -> None:
    response = await book(client, world, "teacher_x", world.a.room_101, MONDAY)
    assert (response.status_code, response.json()["code"]) == (409, "slot_taken")
    assert (await book(client, world, "teacher_x", world.a.room_101, MONDAY, 2)).status_code == 201


async def test_who_may_book(client: httpx.AsyncClient, world: World, room_202: uuid.UUID) -> None:
    for who in ("student_a1", "dean_a", "rector"):
        assert (await book(client, world, who, room_202, TUESDAY)).status_code == 403
    assert (await book(client, world, "admin", room_202, TUESDAY)).status_code == 201


async def test_dates_and_slots(
    client: httpx.AsyncClient, world: World, room_202: uuid.UUID
) -> None:
    past = await book(client, world, "teacher_x", room_202, "2026-12-13")
    assert (past.status_code, past.json()["code"]) == (422, "date_past")
    far = await book(client, world, "teacher_x", room_202, "2027-01-14")
    assert (far.status_code, far.json()["code"]) == (422, "date_too_far")
    unknown = await book(client, world, "teacher_x", room_202, TUESDAY, 3)
    assert (unknown.status_code, unknown.json()["code"]) == (422, "slot_unknown")
    # Today at 08:00 the 09:00 pair has not ended yet.
    assert (await book(client, world, "teacher_x", room_202, "2026-12-14")).status_code == 201


async def test_day_view_hides_who_and_why_from_students(
    client: httpx.AsyncClient, world: World, room_202: uuid.UUID
) -> None:
    booked = (await book(client, world, "teacher_x", room_202, MONDAY)).json()

    staff = await day_view(client, world, "teacher_y", MONDAY)
    assert [c["state"] for c in staff["101"]["cells"]] == ["lesson", "free"]
    cell = staff["202"]["cells"][0]
    assert cell["state"] == "booking"
    assert cell["booking"]["id"] == booked["id"]
    assert cell["booking"]["purpose"] == "Консультация"
    assert cell["booking"]["by"]
    assert not cell["booking"]["mine"]
    assert staff["202"]["capacity"] == 25

    own = await day_view(client, world, "teacher_x", MONDAY)
    assert own["202"]["cells"][0]["booking"]["mine"] is True

    student = await day_view(client, world, "student_a1", MONDAY)
    ref = student["202"]["cells"][0]["booking"]
    assert (ref["by"], ref["purpose"]) == (None, None)


async def test_free_rooms_fit_the_people_tightest_first(
    client: httpx.AsyncClient, world: World, room_202: uuid.UUID
) -> None:
    async def free(day: str, seats: int) -> list[str]:
        response = await client.get(
            "/bookings/free",
            params={"date": day, "slot": 1, "seats": seats},
            headers=await world.h(client, world.a.teacher_x),
        )
        assert response.status_code == 200, response.text
        return [r["name"] for r in response.json()]

    assert await free(TUESDAY, 20) == ["202", "101"]
    assert await free(TUESDAY, 30) == ["101"]
    assert await free(MONDAY, 20) == ["202"]  # 101 has a lesson
    assert await free(MONDAY, 30) == []
    await book(client, world, "teacher_x", room_202, TUESDAY)
    assert await free(TUESDAY, 20) == ["101"]


async def test_cancel_own_or_as_admin(
    client: httpx.AsyncClient, world: World, room_202: uuid.UUID
) -> None:
    booking = (await book(client, world, "teacher_x", room_202, TUESDAY)).json()
    url = f"/bookings/{booking['id']}"
    other = await client.delete(url, headers=await world.h(client, world.a.teacher_y))
    assert other.status_code == 404

    mine = await client.get("/bookings/mine", headers=await world.h(client, world.a.teacher_x))
    assert [b["id"] for b in mine.json()] == [booking["id"]]

    admin = await client.delete(url, headers=await world.h(client, world.a.admin))
    assert admin.status_code == 204
    assert (
        await client.delete(url, headers=await world.h(client, world.a.admin))
    ).status_code == 404
    # The slot is free again.
    assert (await book(client, world, "teacher_y", room_202, TUESDAY)).status_code == 201
    mine = await client.get("/bookings/mine", headers=await world.h(client, world.a.teacher_x))
    assert mine.json() == []


async def test_limit_of_upcoming_bookings(
    client: httpx.AsyncClient, world: World, room_202: uuid.UUID
) -> None:
    for day in range(15, 25):  # ten days, 15.12 .. 24.12
        response = await book(client, world, "teacher_y", room_202, f"2026-12-{day}", 2)
        assert response.status_code == 201, response.text
    extra = await book(client, world, "teacher_y", room_202, "2026-12-25", 2)
    assert (extra.status_code, extra.json()["code"]) == (409, "too_many_bookings")


async def test_another_university(
    client: httpx.AsyncClient, world: World, room_202: uuid.UUID
) -> None:
    assert world.b is not None
    foreign = await book(client, world, "teacher_x", world.b.room_101, TUESDAY)
    assert foreign.status_code == 404
    await book(client, world, "teacher_x", room_202, TUESDAY)
    response = await client.get(
        "/bookings/day", params={"date": TUESDAY}, headers=await world.h(client, world.b.teacher_x)
    )
    states = {r["name"]: [c["state"] for c in r["cells"]] for r in response.json()["rooms"]}
    assert states["202"] == ["free", "free"]


async def test_the_database_refuses_a_double_booking(
    app_engine: AsyncEngine, world: World, room_202: uuid.UUID
) -> None:
    """The guard holds even if the code is bypassed: the partial unique index."""
    values = {
        "room_id": room_202,
        "booked_by": world.a.teacher_x.id,
        "day": date(2026, 12, 22),
        "slot": 1,
    }
    async with app_engine.begin() as conn:
        await set_tenant(conn, world.a.university_id)
        first = await insert(conn, "room_bookings", **values)
    with pytest.raises(IntegrityError):  # noqa: PT012  # the transaction around it rolls back
        async with app_engine.begin() as conn:
            await set_tenant(conn, world.a.university_id)
            await insert(conn, "room_bookings", **values)
    async with app_engine.begin() as conn:
        await set_tenant(conn, world.a.university_id)
        await conn.execute(
            text("UPDATE room_bookings SET cancelled_at = now() WHERE id = :id"), {"id": first}
        )
        await insert(conn, "room_bookings", **values)  # a cancelled one frees the slot


async def test_a_pair_that_is_over(
    client: httpx.AsyncClient,
    world: World,
    room_202: uuid.UUID,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Today's ended pair leaves `/mine`, frees a place in the limit, cannot be cancelled."""
    today = (await book(client, world, "teacher_y", room_202, "2026-12-14")).json()
    for day in range(15, 24):  # nine more: ten upcoming in all
        assert (
            await book(client, world, "teacher_y", room_202, f"2026-12-{day}", 2)
        ).status_code == 201
    headers = await world.h(client, world.a.teacher_y)
    full = await book(client, world, "teacher_y", room_202, "2026-12-24", 2)
    assert full.json()["code"] == "too_many_bookings"

    monkeypatch.setattr(bookings, "_now", lambda: datetime(2026, 12, 14, 6, 0, tzinfo=UTC))  # 11:00
    mine = (await client.get("/bookings/mine", headers=headers)).json()
    assert today["id"] not in [b["id"] for b in mine]
    assert len(mine) == 9
    assert (await book(client, world, "teacher_y", room_202, "2026-12-24", 2)).status_code == 201

    for who in ("teacher_y", "admin"):
        response = await client.delete(
            f"/bookings/{today['id']}", headers=await world.h(client, getattr(world.a, who))
        )
        assert (response.status_code, response.json()["code"]) == (409, "booking_past"), who


async def test_a_room_with_a_booking_refuses_deletion_even_cancelled(
    client: httpx.AsyncClient, world: World, room_202: uuid.UUID
) -> None:
    """A cancelled booking is the audit trail: the room still can't be made to lose it."""
    admin = await world.h(client, world.a.admin)
    booked = await book(client, world, "admin", room_202, TUESDAY)
    assert booked.status_code == 201, booked.text

    refused = await client.delete(f"/structure/rooms/{room_202}", headers=admin)
    assert (refused.status_code, refused.json()["code"]) == (409, "room_has_bookings")

    cancelled = await client.delete(f"/bookings/{booked.json()['id']}", headers=admin)
    assert cancelled.status_code == 204
    still_refused = await client.delete(f"/structure/rooms/{room_202}", headers=admin)
    assert (still_refused.status_code, still_refused.json()["code"]) == (409, "room_has_bookings")
