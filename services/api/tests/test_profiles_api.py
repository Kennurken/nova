"""Student profiles (DF5) against real Postgres: who reads, who writes, what stays hidden.

Campus: `tests/structure_helpers.py`. Who sees whom is the visibility of the group lists:

| caller | student_a1 (CS-21) | student_b1 (EC-21) |
|:---|:---|:---|
| student_a1 | own | 404 |
| student_a1b | classmate | 404 |
| student_a2 | 404 | 404 |
| curator_a, dean_a | yes | by their own groups |
| rector, admin | yes | yes |
"""

import asyncio
import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.main import create_app
from app.profiles.photo import to_data_url
from app.security import ratelimit
from tests.auth_helpers import Account, client_for
from tests.structure_helpers import set_tenant
from tests.test_profile_rules import jpeg, segment
from tests.test_structure_api import World, make_world

ABOUT = "Пишу на Python, ищу команду на хакатон."
FULL: dict[str, Any] = {
    "about": f"  {ABOUT} ",
    "contacts": {
        "github": {"value": "https://github.com/octocat", "public": True},
        "telegram": {"value": "@nova_demo", "public": False},
        "whatsapp": {"value": "8 700 123 45 67"},
        "linkedin": None,
    },
    "projects": [
        {"title": "Расписание автобусов", "about": "Втроём", "url": "example.com/bus"},
        {"title": "Бот"},
    ],
}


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


async def save(
    client: httpx.AsyncClient, world: World, who: Account, body: dict[str, Any] = FULL
) -> dict[str, Any]:
    response = await client.put(
        "/students/me/profile", json=body, headers=await world.h(client, who)
    )
    assert response.status_code == 200, response.text
    out: dict[str, Any] = response.json()
    return out


async def read(
    client: httpx.AsyncClient, world: World, who: Account, student: uuid.UUID
) -> httpx.Response:
    return await client.get(f"/students/{student}/profile", headers=await world.h(client, who))


async def test_a_student_fills_in_the_profile(client: httpx.AsyncClient, world: World) -> None:
    me = world.a.student_a1
    headers = await world.h(client, me)
    empty = (await client.get("/students/me/profile", headers=headers)).json()
    assert empty["about"] == ""
    assert empty["projects"] == []
    assert empty["photo"] is None
    assert set(empty["contacts"].values()) == {None}
    assert empty["group_code"] == "CS-21"

    saved = await save(client, world, me)
    assert saved["about"] == ABOUT
    assert saved["contacts"] == {
        "github": {"value": "octocat", "public": True},
        "telegram": {"value": "nova_demo", "public": False},
        "whatsapp": {"value": "77001234567", "public": False},  # hidden unless asked
        "linkedin": None,
    }
    assert saved["projects"] == [
        {
            "title": "Расписание автобусов",
            "about": "Втроём",
            "url": "https://example.com/bus",
        },
        {"title": "Бот", "about": "", "url": None},
    ]
    assert (await client.get("/students/me/profile", headers=headers)).json() == saved
    # One's own id gives the same answer, hidden contacts included.
    assert (await read(client, world, me, me.id)).json() == saved

    cleared = await save(client, world, me, {})
    assert cleared == empty


async def test_hidden_contacts_reach_nobody_else(client: httpx.AsyncClient, world: World) -> None:
    a = world.a
    await save(client, world, a.student_a1)
    for viewer in (a.student_a1b, a.curator_a, a.dean_a, a.rector, a.admin):
        response = await read(client, world, viewer, a.student_a1.id)
        assert response.status_code == 200, viewer.login
        assert response.json()["contacts"] == {
            "github": {"value": "octocat", "public": True},
            "telegram": None,
            "whatsapp": None,
            "linkedin": None,
        }
        assert "nova_demo" not in response.text
        assert "7700" not in response.text


async def test_a_profile_is_seen_by_those_who_see_the_group(
    client: httpx.AsyncClient, world: World
) -> None:
    a, b = world.a, world.b
    assert b is not None
    # Another group, another faculty, another university: like a student who does not exist.
    hidden = [
        (a.student_a2, a.student_a1.id),
        (a.student_b1, a.student_a1.id),
        (a.student_a1, a.student_b1.id),
        (a.dean_b, a.student_a1.id),
        (a.admin, b.student_a1.id),
        (a.rector, uuid.uuid4()),
        (a.admin, a.teacher_x.id),  # exists, not a student
        (a.admin, a.admin.id),
    ]
    for viewer, target in hidden:
        response = await read(client, world, viewer, target)
        assert response.status_code == 404, (viewer.login, target)
        assert response.json()["code"] == "not_found"

    # A teacher opens exactly the profiles of the groups whose roster they see.
    for teacher in (a.teacher_x, a.teacher_y):
        groups = await client.get("/structure/groups", headers=await world.h(client, teacher))
        codes = {g["code"] for g in groups.json()}
        for student, code in ((a.student_a1, "CS-21"), (a.student_b1, "EC-21")):
            response = await read(client, world, teacher, student.id)
            assert response.status_code == (200 if code in codes else 404)


async def test_only_students_edit_and_only_their_own(
    client: httpx.AsyncClient, world: World
) -> None:
    a = world.a
    for who in (a.teacher_x, a.curator_a, a.dean_a, a.admin):
        headers = await world.h(client, who)
        for method, path in (
            ("GET", "/students/me/profile"),
            ("PUT", "/students/me/profile"),
            ("PUT", "/students/me/photo"),
            ("DELETE", "/students/me/photo"),
        ):
            response = await client.request(method, path, json={}, headers=headers)
            assert response.status_code == 403, (who.login, method, path)
    # There is no way to name somebody else.
    response = await client.put(
        f"/students/{a.student_a1b.id}/profile", json=FULL, headers=await world.h(client, a.admin)
    )
    assert response.status_code == 405
    await save(client, world, a.student_a1)
    assert (await read(client, world, a.admin, a.student_a1b.id)).json()["about"] == ""


@pytest.mark.parametrize(
    ("body", "loc"),
    [
        ({"about": "x" * 501}, ["body", "about"]),
        ({"about": "a\x00b"}, ["body", "about"]),
        ({"contacts": {"github": {"value": "javascript:alert(1)"}}}, ["body", "contacts"]),
        ({"contacts": {"myspace": {"value": "x"}}}, ["body", "contacts"]),
        ({"projects": [{"title": " "}]}, ["body", "projects"]),
        ({"projects": [{"title": "a", "url": "javascript:alert(1)"}]}, ["body", "projects"]),
        ({"projects": [{"title": "a"}] * 7}, ["body", "projects"]),
        ({"student_id": str(uuid.uuid4())}, ["body", "student_id"]),
    ],
)
async def test_bad_input_is_refused_whole(
    client: httpx.AsyncClient, world: World, body: dict[str, Any], loc: list[str]
) -> None:
    me = world.a.student_a1
    await save(client, world, me)
    headers = await world.h(client, me)
    response = await client.put("/students/me/profile", json=body, headers=headers)
    assert response.status_code == 422
    assert response.json()["details"][0]["loc"][:2] == loc
    kept = (await client.get("/students/me/profile", headers=headers)).json()
    assert kept["about"] == ABOUT


async def test_the_photo_is_stored_without_metadata(
    client: httpx.AsyncClient, world: World
) -> None:
    a = world.a
    await save(client, world, a.student_a1)
    headers = await world.h(client, a.student_a1)
    with_gps = jpeg(320, 320, segment(0xE1, b"Exif GPS 43.2,76.9"))
    response = await client.put(
        "/students/me/photo", json={"photo": to_data_url(with_gps)}, headers=headers
    )
    assert response.status_code == 200, response.text
    assert response.json() == {"photo": to_data_url(jpeg())}
    seen = (await read(client, world, a.student_a1b, a.student_a1.id)).json()
    assert seen["photo"] == to_data_url(jpeg())
    assert seen["about"] == ABOUT  # the photo and the text do not overwrite each other
    await save(client, world, a.student_a1, {"about": "new"})
    assert (await read(client, world, a.student_a1, a.student_a1.id)).json()["photo"] is not None

    for bad in ("", "data:image/svg+xml;base64,PHN2Zz4=", to_data_url(jpeg(9000, 9000))):
        response = await client.put("/students/me/photo", json={"photo": bad}, headers=headers)
        assert response.status_code == 422
        assert response.json()["code"] == "bad_photo"

    assert (await client.delete("/students/me/photo", headers=headers)).status_code == 204
    assert (await read(client, world, a.student_a1, a.student_a1.id)).json()["photo"] is None


async def test_two_first_saves_at_once_keep_one_row(
    client: httpx.AsyncClient, world: World, owner_engine: AsyncEngine
) -> None:
    me = world.a.student_a1
    await world.h(client, me)  # sign in once, before the race
    await asyncio.gather(*(save(client, world, me, {"about": str(n)}) for n in range(4)))
    async with owner_engine.connect() as conn:
        await set_tenant(conn, world.a.university_id)
        count = await conn.scalar(
            text("SELECT count(*) FROM student_profiles WHERE student_id = :s"), {"s": me.id}
        )
    assert count == 1


@pytest.mark.parametrize(
    ("column", "value"),
    [("photo", "decode(repeat('ff', 100001), 'hex')"), ("projects", "'[1,2,3,4,5,6,7]'::jsonb")],
)
async def test_the_database_holds_the_limits_too(
    world: World, owner_engine: AsyncEngine, column: str, value: str
) -> None:
    async with owner_engine.connect() as conn:
        await set_tenant(conn, world.a.university_id)
        with pytest.raises(IntegrityError):
            await conn.execute(
                text(f"INSERT INTO student_profiles (student_id, {column}) VALUES (:s, {value})"),
                {"s": world.a.student_a1.id},
            )
