"""Student search and card (DEMO-B4) against real Postgres.

Campus and people: `tests/structure_helpers.py`. Names there are `Person NN <key>`,
e.g. `Person 09 student_a1`. Who sees whom, by hand from the campus diagram:

| caller | students |
|:---|:---|
| curator_a | student_a1, student_a1b (CS-21 only, not CS-22 without a curator) |
| curator_b | student_b1 |
| dean_a | student_a1, student_a1b, student_a2 (faculty FIT) |
| dean_b | student_b1 |
| rector, admin | all four |
| teachers, students | 403 |
"""

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.main import create_app
from app.security import ratelimit
from app.structure.courses import course_on
from tests.auth_helpers import Account, client_for, make_user
from tests.structure_helpers import Campus, set_tenant
from tests.test_structure_api import World, make_world

ALL = ("student_a1", "student_a1b", "student_a2", "student_b1")
EXPECTED: dict[str, tuple[str, ...]] = {
    "curator_a": ("student_a1", "student_a1b"),
    "curator_b": ("student_b1",),
    "dean_a": ("student_a1", "student_a1b", "student_a2"),
    "dean_b": ("student_b1",),
    "rector": ALL,
    "admin": ALL,
}
FORBIDDEN = ("teacher_x", "teacher_y", "student_a1", "student_b1")


@pytest.fixture(scope="module")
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


def person(campus: Campus, key: str) -> Account:
    account = getattr(campus, key)
    assert isinstance(account, Account)
    return account


def ids_of(campus: Campus, keys: tuple[str, ...]) -> set[uuid.UUID]:
    return {person(campus, k).id for k in keys}


async def search(
    client: httpx.AsyncClient, world: World, caller: Account, **params: Any
) -> list[dict[str, Any]]:
    response = await client.get("/students", params=params, headers=await world.h(client, caller))
    assert response.status_code == 200, response.text
    body: list[dict[str, Any]] = response.json()
    return body


@pytest.mark.parametrize("caller", sorted(EXPECTED))
async def test_each_role_finds_only_its_students(
    client: httpx.AsyncClient, world: World, caller: str
) -> None:
    a = world.a
    found = await search(client, world, person(a, caller))
    assert {s["id"] for s in found} == {str(i) for i in ids_of(a, EXPECTED[caller])}
    for student in found:
        assert student["login"]
        assert student["group_code"] in {"CS-21", "CS-22", "EC-21"}

    for key in ALL:
        response = await client.get(
            f"/students/{person(a, key).id}", headers=await world.h(client, person(a, caller))
        )
        assert response.status_code == (200 if key in EXPECTED[caller] else 404), (caller, key)


@pytest.mark.parametrize("caller", FORBIDDEN)
async def test_teachers_and_students_may_not_search(
    client: httpx.AsyncClient, world: World, caller: str
) -> None:
    headers = await world.h(client, person(world.a, caller))
    assert (await client.get("/students", headers=headers)).status_code == 403
    student = world.a.student_a1.id
    assert (await client.get(f"/students/{student}", headers=headers)).status_code == 403


async def test_another_university_is_never_found(client: httpx.AsyncClient, world: World) -> None:
    b = world.b
    assert b is not None
    admin_a = world.a.admin
    found = await search(client, world, admin_a)
    assert {s["id"] for s in found}.isdisjoint({str(i) for i in ids_of(b, ALL)})
    # Same campus, same names: a search by name stays at home too.
    found = await search(client, world, admin_a, q="student_b1")
    assert [s["id"] for s in found] == [str(world.a.student_b1.id)]
    response = await client.get(
        f"/students/{b.student_b1.id}", headers=await world.h(client, admin_a)
    )
    assert response.status_code == 404


async def test_search_by_part_of_name_or_login(client: httpx.AsyncClient, world: World) -> None:
    a = world.a
    curator = a.curator_a
    by_name = await search(client, world, curator, q="  STUDENT_A1B ")  # trimmed, any case
    assert [s["id"] for s in by_name] == [str(a.student_a1b.id)]
    by_login = await search(client, world, curator, q=a.student_a1.login[:12])
    assert str(a.student_a1.id) in {s["id"] for s in by_login}
    assert await search(client, world, curator, q="student_b1") == []  # not hers
    assert len(await search(client, world, curator, q="")) == 2  # empty: everyone in scope
    in_group = await search(client, world, a.dean_a, group_id=str(a.group_a2))
    assert [s["id"] for s in in_group] == [str(a.student_a2.id)]


@pytest.mark.parametrize("wildcard", ["%", "_", "\\", "student%a1"])
async def test_wildcards_match_literally(
    client: httpx.AsyncClient, world: World, wildcard: str
) -> None:
    # No name or login holds these characters: a LIKE wildcard would match everyone.
    found = await search(client, world, world.a.admin, q=wildcard)
    assert found == [] or all(wildcard in (s["full_name"] + s["login"]) for s in found)


async def _rename(
    engine: AsyncEngine, university_id: uuid.UUID, user: uuid.UUID, name: str
) -> None:
    async with engine.begin() as conn:
        await set_tenant(conn, university_id)
        await conn.execute(
            text("UPDATE users SET full_name = :n WHERE id = :id"), {"n": name, "id": user}
        )


async def test_kazakh_and_russian_names_ignore_case(
    client: httpx.AsyncClient, world: World, app_engine: AsyncEngine
) -> None:
    a = world.a
    student = a.student_a2.id
    await _rename(app_engine, a.university_id, student, "Сейтқали Әлия")
    try:
        for q in ("әлия", "ӘЛИЯ", "сейтқали"):
            found = await search(client, world, a.dean_a, q=q)
            assert [s["id"] for s in found] == [str(student)], q
    finally:
        await _rename(app_engine, a.university_id, student, world.names[student] or "")


async def test_the_card_names_group_and_curator(client: httpx.AsyncClient, world: World) -> None:
    a = world.a
    response = await client.get(
        f"/students/{a.student_a1.id}", headers=await world.h(client, a.curator_a)
    )
    assert response.status_code == 200
    card = response.json()
    assert card["group_id"] == str(a.group_a1)
    assert card["group_code"] == "CS-21"
    assert card["curator_id"] == str(a.curator_a.id)
    assert card["curator_name"] == world.names[a.curator_a.id]
    assert card["full_name"] == world.names[a.student_a1.id]

    no_curator = await client.get(
        f"/students/{a.student_a2.id}", headers=await world.h(client, a.dean_a)
    )
    assert no_curator.status_code == 200
    assert no_curator.json()["curator_id"] is None


async def _admitted(
    engine: AsyncEngine, university_id: uuid.UUID, group: uuid.UUID, year: int | None
) -> None:
    async with engine.begin() as conn:
        await set_tenant(conn, university_id)
        await conn.execute(
            text("UPDATE study_groups SET admission_year = :y WHERE id = :id"),
            {"y": year, "id": group},
        )


async def test_a_student_sees_where_they_study(
    client: httpx.AsyncClient, world: World, app_engine: AsyncEngine
) -> None:
    a = world.a
    headers = await world.h(client, a.student_a1)
    place = (await client.get("/students/me", headers=headers)).json()
    assert place == {
        "group_id": str(a.group_a1),
        "group_code": "CS-21",
        "course": None,  # the year of admission is not filled
        "department": {"code": "CS", "name": "Computer Science"},
        "faculty": {"code": "FIT", "name": "Information Technology"},
        "curator_name": world.names[a.curator_a.id],
    }
    today = datetime.now(UTC).date()
    await _admitted(app_engine, a.university_id, a.group_a1, today.year - 1)
    try:
        place = (await client.get("/students/me", headers=headers)).json()
        assert place["course"] == course_on(today.year - 1, today)
    finally:
        await _admitted(app_engine, a.university_id, a.group_a1, None)


async def test_each_student_gets_only_their_own_place(
    client: httpx.AsyncClient, world: World
) -> None:
    a, b = world.a, world.b
    assert b is not None
    for student, group, curator in (
        (a.student_a2, a.group_a2, None),
        (a.student_b1, a.group_b1, world.names[a.curator_b.id]),
        (b.student_a1, b.group_a1, world.names[b.curator_a.id]),
    ):
        place = (await client.get("/students/me", headers=await world.h(client, student))).json()
        assert place["group_id"] == str(group)
        assert place["curator_name"] == curator


@pytest.mark.parametrize("caller", ["teacher_x", "curator_a", "dean_a", "rector", "admin"], ids=str)
async def test_staff_have_no_place_of_study(
    client: httpx.AsyncClient, world: World, caller: str
) -> None:
    headers = await world.h(client, person(world.a, caller))
    assert (await client.get("/students/me", headers=headers)).status_code == 403


async def test_a_student_without_a_group_is_told_so(
    client: httpx.AsyncClient, world: World, app_engine: AsyncEngine, owner_engine: AsyncEngine
) -> None:
    loner = await make_user(app_engine, owner_engine, world.a.university_id, "student")
    response = await client.get("/students/me", headers=await world.h(client, loner))
    assert response.status_code == 404
    assert response.json()["code"] == "no_group"
