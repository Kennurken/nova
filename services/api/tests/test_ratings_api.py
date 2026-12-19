"""The rating (DF6) against real Postgres: who sees a group's rating and what is hidden.

Campus: `tests/structure_helpers.py`. Grades are milestones, three or more per student:

| student | group | department | average |
|:---|:---|:---|:---|
| student_a1 | CS-21 | CS | 80.0 |
| student_a1b | CS-21 | CS | 40.0, "attention" |
| student_a2 | CS-22 | CS | 91.3, the best of CS |
| student_b1 | EC-21 | ECON | 70.0, the best of ECON |
"""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine

from app.api import ratings
from app.main import create_app
from app.profiles.photo import to_data_url
from app.security import ratelimit
from tests.auth_helpers import client_for
from tests.structure_helpers import Campus
from tests.test_profile_rules import jpeg
from tests.test_shop_api import TEN_POINTS, buy, give
from tests.test_structure_api import World, make_world

POINTS = {
    "student_a1": ("teacher_x", "prog", (70, 80, 90)),
    "student_a1b": ("teacher_x", "prog", (30, 40, 50)),
    "student_a2": ("teacher_y", "math", (90, 92, 92)),
    "student_b1": ("teacher_z", "econ", (70, 70, 70)),
}
KINDS = ("midterm1", "midterm2", "exam")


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


async def grade(
    client: httpx.AsyncClient, world: World, student: str, points: tuple[int, ...] | None = None
) -> None:
    c = world.a
    teacher, subject, usual = POINTS[student]
    headers = await world.h(client, getattr(c, teacher))
    for kind, value in zip(KINDS, points or usual, strict=False):
        response = await client.put(
            f"/grades/{getattr(c, student).id}/subjects/{getattr(c, f'subj_{subject}')}/{kind}",
            json={"term_id": str(c.term), "points": value},
            headers=headers,
        )
        assert response.status_code == 200, response.text


async def grade_all(client: httpx.AsyncClient, world: World) -> None:
    for student in POINTS:
        await grade(client, world, student)


async def rating(
    client: httpx.AsyncClient,
    world: World,
    who: str,
    group: uuid.UUID,
    term: uuid.UUID | None = None,
) -> httpx.Response:
    return await client.get(
        f"/ratings/groups/{group}",
        params={"term_id": str(term or world.a.term)},
        headers=await world.h(client, getattr(world.a, who)),
    )


async def best(client: httpx.AsyncClient, world: World, who: str) -> httpx.Response:
    return await client.get(
        "/ratings/departments",
        params={"term_id": str(world.a.term)},
        headers=await world.h(client, getattr(world.a, who)),
    )


def names(c: Campus, body: list[dict[str, Any]]) -> list[str]:
    known = {str(getattr(c, s).id): s for s in POINTS}
    return [known[row["student_id"]] for row in body]


async def test_the_staff_see_the_whole_group(client: httpx.AsyncClient, world: World) -> None:
    await grade_all(client, world)
    c = world.a
    for who in ("teacher_x", "teacher_y", "curator_a", "dean_a", "rector", "admin"):
        response = await rating(client, world, who, c.group_a1)
        assert response.status_code == 200, who
        body = response.json()
        assert body["group_code"] == "CS-21"
        assert (body["min_grades"], body["attention_below"]) == (3, 50)
        first, second = body["entries"]
        assert names(c, body["entries"]) == ["student_a1", "student_a1b"]
        assert (first["place"], first["average"], first["podium"]) == (1, 80.0, True)
        assert (second["place"], second["average"], second["podium"]) == (2, 40.0, False)
        assert (first["attention"], second["attention"]) == (False, True)
        assert not first["hidden"]
        assert not second["hidden"]


async def test_a_classmate_gets_the_podium_and_nothing_about_the_rest(
    client: httpx.AsyncClient, world: World
) -> None:
    await grade_all(client, world)
    c = world.a
    podium, rest = (await rating(client, world, "student_a1", c.group_a1)).json()["entries"]
    assert podium["student_id"] == str(c.student_a1.id)
    assert rest == {
        "student_id": str(c.student_a1b.id),
        "full_name": rest["full_name"],
        "place": None,
        "average": None,
        "podium": False,
        "attention": False,
        "hidden": True,
        "photo": None,
        "frame": None,
        "theme": None,
    }

    # The student with the mark sees it, and the podium above.
    top, me = (await rating(client, world, "student_a1b", c.group_a1)).json()["entries"]
    assert (top["place"], top["average"]) == (1, 80.0)
    assert (me["place"], me["average"], me["attention"], me["hidden"]) == (2, 40.0, True, False)


async def test_a_classmate_without_a_place_looks_like_any_hidden_one(
    client: httpx.AsyncClient, world: World
) -> None:
    await grade(client, world, "student_a1")
    c = world.a
    _, rest = (await rating(client, world, "student_a1", c.group_a1)).json()["entries"]
    assert rest["hidden"]
    _, seen = (await rating(client, world, "curator_a", c.group_a1)).json()["entries"]
    assert (seen["place"], seen["average"], seen["hidden"]) == (None, None, False)


async def test_two_grades_are_not_enough_for_a_place(
    client: httpx.AsyncClient, world: World
) -> None:
    await grade(client, world, "student_a1", (10, 10))
    entries = (await rating(client, world, "curator_a", world.a.group_a1)).json()["entries"]
    assert all(e["place"] is None and not e["attention"] for e in entries)


async def test_another_group_term_or_university_is_not_found(
    client: httpx.AsyncClient, world: World
) -> None:
    c = world.a
    assert world.b is not None
    for who in ("student_a2", "student_b1", "teacher_z", "curator_b", "dean_b"):
        assert (await rating(client, world, who, c.group_a1)).status_code == 404, who
    assert (await rating(client, world, "admin", world.b.group_a1)).status_code == 404
    for term in (uuid.uuid4(), world.b.term):
        assert (await rating(client, world, "admin", c.group_a1, term)).status_code == 404


async def test_another_term_has_its_own_rating(client: httpx.AsyncClient, world: World) -> None:
    await grade_all(client, world)
    c = world.a
    body = (await rating(client, world, "admin", c.group_a1, c.term_spring)).json()
    assert [e["place"] for e in body["entries"]] == [None, None]


async def test_the_best_of_each_department(client: httpx.AsyncClient, world: World) -> None:
    await grade_all(client, world)
    c = world.a
    for who, expected in (
        ("teacher_x", ["student_a2"]),  # teaches CS-21 only, the department is the same
        ("teacher_z", ["student_b1"]),
        ("dean_a", ["student_a2"]),
        ("dean_b", ["student_b1"]),
        ("rector", ["student_a2", "student_b1"]),
        ("admin", ["student_a2", "student_b1"]),
    ):
        response = await best(client, world, who)
        assert response.status_code == 200, who
        assert names(c, response.json()) == expected, who
    row = (await best(client, world, "dean_a")).json()[0]
    assert row["department"] == {"code": "CS", "name": "Computer Science"}
    assert (row["group_code"], row["average"]) == ("CS-22", 91.3)
    for who in ("student_a1", "curator_a"):
        assert (await best(client, world, who)).status_code == 403, who


async def test_no_best_below_the_attention_line_and_equals_are_both_named(
    client: httpx.AsyncClient, world: World
) -> None:
    await grade(client, world, "student_a1b")
    assert (await best(client, world, "dean_a")).json() == []
    await grade(client, world, "student_a1")
    await grade(client, world, "student_a2", (80, 80, 80))
    assert names(world.a, (await best(client, world, "dean_a")).json()) == [
        "student_a1",
        "student_a2",
    ]


async def test_the_best_students_profile_opens_for_those_who_see_the_name(
    client: httpx.AsyncClient, world: World
) -> None:
    c = world.a

    async def profile(who: str, student: str) -> int:
        response = await client.get(
            f"/students/{getattr(c, student).id}/profile",
            headers=await world.h(client, getattr(c, who)),
        )
        return response.status_code

    assert await profile("teacher_x", "student_a2") == 404  # not the best yet
    await grade_all(client, world)
    assert await profile("teacher_x", "student_a2") == 200
    assert await profile("teacher_x", "student_b1") == 404  # another department's best
    assert await profile("teacher_z", "student_a2") == 404
    assert await profile("student_a1", "student_a2") == 404  # students get no such exception
    assert await profile("curator_a", "student_a2") == 404


async def put_photo(client: httpx.AsyncClient, world: World, student: str, photo: bytes) -> None:
    response = await client.put(
        "/students/me/photo",
        json={"photo": to_data_url(photo)},
        headers=await world.h(client, getattr(world.a, student)),
    )
    assert response.status_code == 200, response.text


async def test_every_row_has_a_photo(client: httpx.AsyncClient, world: World) -> None:
    await grade_all(client, world)
    c = world.a
    for student in ("student_a1", "student_a1b"):
        await put_photo(client, world, student, jpeg())
    for who in ("curator_a", "student_a1"):
        first, second = (await rating(client, world, who, c.group_a1)).json()["entries"]
        assert first["photo"] == to_data_url(jpeg()), who
        assert second["photo"] == to_data_url(jpeg()), who  # off the podium, hidden for a1


async def test_past_the_budget_only_the_podium_and_my_row_keep_photos(
    client: httpx.AsyncClient, world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    await grade_all(client, world)
    c = world.a
    for student in ("student_a1", "student_a1b"):
        await put_photo(client, world, student, jpeg())
    monkeypatch.setattr(ratings, "PHOTO_BUDGET_BYTES", len(jpeg()) - 1)
    first, second = (await rating(client, world, "curator_a", c.group_a1)).json()["entries"]
    assert first["photo"] is not None  # the podium
    assert second["photo"] is None
    _, me = (await rating(client, world, "student_a1b", c.group_a1)).json()["entries"]
    assert me["photo"] is not None  # my own row, off the podium


async def test_the_frame_shows_on_every_row(client: httpx.AsyncClient, world: World) -> None:
    c = world.a
    # 10 shop points each. a1b's low grades put an average below 50 on it: no podium.
    await give(client, world, TEN_POINTS)
    await give(client, world, (*TEN_POINTS, 10, 10, 10, 10), student="student_a1b")
    for row in (await rating(client, world, "student_a1", c.group_a1)).json()["entries"]:
        assert row["frame"] is None

    for student, frame in (("student_a1", "frame.simple"), ("student_a1b", "frame.simple")):
        assert (await buy(client, world, frame, student)).status_code == 201
        response = await client.put(
            "/shop/equipped",
            json={"kind": "frame", "item_id": frame},
            headers=await world.h(client, getattr(c, student)),
        )
        assert response.status_code == 200, response.text
    podium, rest = (await rating(client, world, "student_a1", c.group_a1)).json()["entries"]
    assert (podium["student_id"], podium["podium"]) == (str(c.student_a1.id), True)
    assert podium["frame"] == "frame.simple"
    assert (rest["student_id"], rest["hidden"]) == (str(c.student_a1b.id), True)
    assert rest["frame"] == "frame.simple"


async def test_the_theme_shows_on_every_row(client: httpx.AsyncClient, world: World) -> None:
    c = world.a
    # 10 shop points each, the price of `theme.midnight`. a1b stays off the podium.
    await give(client, world, TEN_POINTS)
    await give(client, world, (*TEN_POINTS, 10, 10, 10, 10), student="student_a1b")
    for row in (await rating(client, world, "student_a1", c.group_a1)).json()["entries"]:
        assert row["theme"] is None

    for student in ("student_a1", "student_a1b"):
        assert (await buy(client, world, "theme.midnight", student)).status_code == 201
        response = await client.put(
            "/shop/equipped",
            json={"kind": "theme", "item_id": "theme.midnight"},
            headers=await world.h(client, getattr(c, student)),
        )
        assert response.status_code == 200, response.text
    podium, rest = (await rating(client, world, "student_a1", c.group_a1)).json()["entries"]
    assert (podium["student_id"], podium["podium"]) == (str(c.student_a1.id), True)
    assert (podium["theme"], podium["frame"]) == ("theme.midnight", None)
    assert (rest["student_id"], rest["hidden"]) == (str(c.student_a1b.id), True)
    assert (rest["theme"], rest["frame"]) == ("theme.midnight", None)


def test_the_photo_budget_skips_a_big_photo_and_takes_a_smaller_one() -> None:
    podium, me, big, small, none = (uuid.uuid4() for _ in range(5))
    photo_of: dict[uuid.UUID, bytes | None] = {
        podium: b"p" * 50,
        me: b"m" * 50,
        big: b"b" * 30,
        small: b"s" * 10,
        none: None,
    }
    sent = ratings.photos_within_budget(
        [podium, big, me, none, small], photo_of, {podium, me}, budget=20
    )
    assert set(sent) == {podium, me, small}
