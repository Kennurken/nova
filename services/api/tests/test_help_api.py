"""Peer help (DF12) against real Postgres.

Campus: `tests/structure_helpers.py`. Averages come from grades given through the grades
API, so every grade has its audit event: PROG class grades from teacher_x on Mondays,
MATH from teacher_y on Tuesdays of the fall term, CS-21. The clock of `app/api/help.py`
is fixed to Wednesday 2026-12-16, 11:00 local, inside the fall term; the local week
began on Monday 2026-12-14 00:00 (UTC+5), which is 2026-12-13 19:00 UTC.

Rules (`app/help/rules.py`): a helper needs 75+ in the subject, the helped student below
60 with at least one grade; one mark of a pair per 7 days; three marks a week; a
confirmed mark gives the helper 5 shop points.
"""

import asyncio
import uuid
from collections.abc import AsyncIterator, Sequence
from datetime import UTC, date, datetime, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.api import help as help_api
from app.main import create_app
from app.security import ratelimit
from tests.auth_helpers import Account, client_for, make_user
from tests.structure_helpers import insert, set_tenant
from tests.test_structure_api import World, make_world

NOW = datetime(2026, 12, 16, 6, 0, tzinfo=UTC)  # Wednesday 11:00 local
MONDAY = datetime(2026, 12, 13, 19, 0, tzinfo=UTC)  # this week's Monday 00:00 local
LAST_MONDAY = date(2026, 11, 23)  # a PROG class of CS-21; earlier Mondays go back weekly
LAST_TUESDAY = date(2026, 11, 24)  # a MATH class of CS-21

Json = dict[str, Any]


class Clock:
    def __init__(self) -> None:
        self.now = NOW


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> Clock:
    fixed = Clock()
    monkeypatch.setattr(help_api, "_now", lambda: fixed.now)
    return fixed


@pytest.fixture
async def world(app_engine: AsyncEngine, owner_engine: AsyncEngine) -> World:
    return await make_world(app_engine, owner_engine, second=True)


@pytest.fixture
async def app(database: object, reset_app_singletons: None, clock: Clock) -> AsyncIterator[FastAPI]:
    await ratelimit.get_redis().flushdb()
    yield create_app()
    await ratelimit.get_redis().flushdb()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async for c in client_for(app):
        yield c


async def classmate(
    world: World, app_engine: AsyncEngine, owner_engine: AsyncEngine, name: str
) -> Account:
    """One more student of CS-21."""
    account = await make_user(app_engine, owner_engine, world.a.university_id, "student")
    async with app_engine.begin() as conn:
        await set_tenant(conn, world.a.university_id)
        await insert(conn, "group_members", group_id=world.a.group_a1, student_id=account.id)
        await conn.execute(
            text("UPDATE users SET full_name = :n WHERE id = :id"), {"n": name, "id": account.id}
        )
    return account


async def grade(
    client: httpx.AsyncClient,
    world: World,
    student: Account,
    points: Sequence[int],
    subject: str = "prog",
) -> None:
    """Class grades of CS-21 on consecutive weeks back from the last class."""
    a = world.a
    lesson, teacher, last = {
        "prog": (a.lesson_a1_prog, a.teacher_x, LAST_MONDAY),
        "math": (a.lesson_a1_math, a.teacher_y, LAST_TUESDAY),
    }[subject]
    headers = await world.h(client, teacher)
    for week, value in enumerate(points):
        response = await client.put(
            f"/grades/{student.id}/lessons/{lesson}",
            json={"held_on": (last - timedelta(weeks=week)).isoformat(), "points": value},
            headers=headers,
        )
        assert response.status_code == 200, response.text


async def strong_and_behind(client: httpx.AsyncClient, world: World) -> None:
    """student_a1: PROG 85.0 (5 shop points from grades); student_a1b: PROG 45.0."""
    await grade(client, world, world.a.student_a1, (90, 80))
    await grade(client, world, world.a.student_a1b, (40, 50))


async def claim(
    client: httpx.AsyncClient,
    world: World,
    helper: Account,
    helped: Account | uuid.UUID,
    subject: uuid.UUID | None = None,
    **extra: Any,
) -> httpx.Response:
    helped_id = helped if isinstance(helped, uuid.UUID) else helped.id
    return await client.post(
        "/help",
        json={
            "helped_id": str(helped_id),
            "subject_id": str(subject or world.a.subj_prog),
            **extra,
        },
        headers=await world.h(client, helper),
    )


async def act(
    client: httpx.AsyncClient, world: World, who: Account, help_id: str, action: str
) -> httpx.Response:
    headers = await world.h(client, who)
    if action == "withdraw":
        return await client.delete(f"/help/{help_id}", headers=headers)
    return await client.post(f"/help/{help_id}/{action}", headers=headers)


async def get(client: httpx.AsyncClient, world: World, who: Account, url: str) -> Any:
    response = await client.get(url, headers=await world.h(client, who))
    assert response.status_code == 200, response.text
    return response.json()


async def marks(engine: AsyncEngine, university_id: uuid.UUID) -> int:
    async with engine.connect() as conn:
        await set_tenant(conn, university_id)
        return int(await conn.scalar(text("SELECT count(*) FROM peer_help")) or 0)


def code(response: httpx.Response) -> tuple[int, str | None]:
    body = response.json() if response.content else {}
    return response.status_code, body.get("code")


# --- suggestions ------------------------------------------------------------------------


async def test_suggestions(
    client: httpx.AsyncClient,
    world: World,
    app_engine: AsyncEngine,
    owner_engine: AsyncEngine,
) -> None:
    a = world.a
    assert await get(client, world, a.student_a1b, "/help/suggestions") == []  # no grades yet
    await strong_and_behind(client, world)

    found = await get(client, world, a.student_a1b, "/help/suggestions")
    assert found == [
        {
            "subject_id": str(a.subj_prog),
            "subject_name": "Programming",
            "my_average": 45.0,
            "helpers": [
                # No average: classmates' grades stay hidden from a student.
                {"student_id": str(a.student_a1.id), "full_name": world.names[a.student_a1.id]}
            ],
        }
    ]
    assert await get(client, world, a.student_a1, "/help/suggestions") == []  # not behind
    assert await get(client, world, a.student_a2, "/help/suggestions") == []  # other group

    # At most three, the best first; 75.0 is strong but a fourth.
    best = await classmate(world, app_engine, owner_engine, "Zz Best")
    good = await classmate(world, app_engine, owner_engine, "Aa Good")
    edge = await classmate(world, app_engine, owner_engine, "Aa Edge")
    weak = await classmate(world, app_engine, owner_engine, "Aa Weak")
    await grade(client, world, best, (95,))
    await grade(client, world, good, (76,))
    await grade(client, world, edge, (75,))
    await grade(client, world, weak, (74,))
    helpers = (await get(client, world, a.student_a1b, "/help/suggestions"))[0]["helpers"]
    assert [h["student_id"] for h in helpers] == [str(best.id), str(a.student_a1.id), str(good.id)]
    assert all(set(h) == {"student_id", "full_name"} for h in helpers)

    # Behind in a subject with no strong classmate: listed with nobody.
    await grade(client, world, a.student_a1b, (20,), "math")
    found = await get(client, world, a.student_a1b, "/help/suggestions")
    assert (found[0]["subject_name"], found[0]["helpers"]) == ("Mathematics", [])


# --- a mark from claim to points --------------------------------------------------------


async def test_claim_confirm_gives_points_and_moves_no_grade(
    client: httpx.AsyncClient, world: World
) -> None:
    a = world.a
    await strong_and_behind(client, world)

    async def rating(who: Account) -> Json:
        response = await client.get(
            f"/ratings/groups/{a.group_a1}",
            params={"term_id": str(a.term)},
            headers=await world.h(client, who),
        )
        assert response.status_code == 200, response.text
        body: Json = response.json()
        return body

    async def journal() -> list[Json]:
        rows: list[Json] = []
        for student in (a.student_a1, a.student_a1b):
            rows += await get(client, world, a.teacher_x, f"/grades?student_id={student.id}")
        return rows

    before = (await rating(a.teacher_x), await rating(a.student_a1), await journal())
    assert (await get(client, world, a.student_a1, "/shop"))["help_points"] == 0

    created = await claim(client, world, a.student_a1, a.student_a1b, note="  loops and lists ")
    assert created.status_code == 201, created.text
    mark = created.json()
    assert set(mark) == {
        "id",
        "helper",
        "helped",
        "subject_id",
        "subject_name",
        "note",
        "status",
        "created_at",
        "decided_at",
        "points",
    }
    assert mark["helper"] == {"id": str(a.student_a1.id), "full_name": world.names[a.student_a1.id]}
    assert mark["helped"]["id"] == str(a.student_a1b.id)
    assert (mark["subject_id"], mark["subject_name"]) == (str(a.subj_prog), "Programming")
    assert (mark["note"], mark["status"], mark["points"]) == ("loops and lists", "pending", 0)
    assert mark["decided_at"] is None
    assert datetime.fromisoformat(mark["created_at"]) == NOW

    pending = await get(client, world, a.student_a1, "/shop")
    assert (pending["earned"], pending["help_points"]) == (5, 0)  # pending gives nothing

    confirmed = await act(client, world, a.student_a1b, mark["id"], "confirm")
    assert confirmed.status_code == 200, confirmed.text
    assert (confirmed.json()["status"], confirmed.json()["points"]) == ("confirmed", 5)
    assert confirmed.json()["decided_at"] is not None

    state = await get(client, world, a.student_a1, "/shop")
    assert (state["earned"], state["help_points"], state["balance"]) == (10, 5, 10)
    assert (await get(client, world, a.student_a1b, "/shop"))["help_points"] == 0

    mine = await get(client, world, a.student_a1, "/help/mine")
    assert ([m["id"] for m in mine["given"]], mine["received"]) == ([mark["id"]], [])
    theirs = await get(client, world, a.student_a1b, "/help/mine")
    assert ([m["id"] for m in theirs["received"]], theirs["given"]) == ([mark["id"]], [])

    after = (await rating(a.teacher_x), await rating(a.student_a1), await journal())
    assert before == after


async def test_claim_refusals(
    client: httpx.AsyncClient, world: World, app_engine: AsyncEngine
) -> None:
    a, b = world.a, world.b
    assert b is not None
    await strong_and_behind(client, world)

    assert code(await claim(client, world, a.student_a1, a.student_a1)) == (422, "self_help")
    assert code(await claim(client, world, a.student_a1, a.student_a2)) == (
        422,
        "not_same_group",
    )
    assert code(await claim(client, world, a.student_a1, a.teacher_x)) == (422, "not_same_group")
    assert code(await claim(client, world, a.student_a1b, a.student_a1)) == (
        422,
        "helper_too_weak",
    )
    # No MATH grades of the helper yet. (Whether the helped one is behind is never told
    # to the helper: see test_a_classmate_not_behind_cannot_confirm.)
    assert code(await claim(client, world, a.student_a1, a.student_a1b, a.subj_math)) == (
        422,
        "helper_too_weak",
    )

    # Unknown, or of another university: the same 404.
    for helped, subject in (
        (uuid.uuid4(), a.subj_prog),
        (b.student_a1.id, a.subj_prog),
        (a.student_a1b.id, uuid.uuid4()),
        (a.student_a1b.id, b.subj_prog),
    ):
        assert code(await claim(client, world, a.student_a1, helped, subject)) == (
            404,
            "not_found",
        )

    too_long = await claim(client, world, a.student_a1, a.student_a1b, note="x" * 201)
    assert too_long.status_code == 422
    extra = await claim(client, world, a.student_a1, a.student_a1b, status="confirmed")
    assert extra.status_code == 422  # the status is never taken from the client
    assert await marks(app_engine, a.university_id) == 0


async def test_a_classmate_not_behind_cannot_confirm(
    client: httpx.AsyncClient, world: World
) -> None:
    """The helper's answer is the same whether the classmate is behind or not; only the
    helped person learns that their own average blocks the confirmation."""
    a = world.a
    await grade(client, world, a.student_a1, (90,), "math")
    await grade(client, world, a.student_a1b, (60,), "math")  # 60.0: not behind

    made = await claim(client, world, a.student_a1, a.student_a1b, a.subj_math)
    assert made.status_code == 201, made.text
    assert (made.json()["status"], made.json()["points"]) == ("pending", 0)

    mark = made.json()["id"]
    assert code(await act(client, world, a.student_a1b, mark, "confirm")) == (
        409,
        "helped_not_behind",
    )
    declined = await act(client, world, a.student_a1b, mark, "decline")
    assert (declined.status_code, declined.json()["status"]) == (200, "declined")
    shop = await get(client, world, a.student_a1, "/shop")
    assert shop["help_points"] == 0


# --- how often --------------------------------------------------------------------------


async def test_pair_cooldown_decline_and_withdraw(
    client: httpx.AsyncClient, world: World, clock: Clock
) -> None:
    a = world.a
    await strong_and_behind(client, world)
    await grade(client, world, a.student_a1, (90,), "math")
    await grade(client, world, a.student_a1b, (30,), "math")

    first = await claim(client, world, a.student_a1, a.student_a1b)
    assert first.status_code == 201, first.text
    again = await claim(client, world, a.student_a1, a.student_a1b)
    assert code(again) == (409, "pair_cooldown")
    other_subject = await claim(client, world, a.student_a1, a.student_a1b, a.subj_math)
    assert code(other_subject) == (409, "pair_cooldown")

    # A declined mark does not hold the pair.
    assert (await act(client, world, a.student_a1b, first.json()["id"], "decline")).json()[
        "status"
    ] == "declined"
    second = await claim(client, world, a.student_a1, a.student_a1b)
    assert second.status_code == 201, second.text

    # A withdrawn one neither.
    withdrawn = await act(client, world, a.student_a1, second.json()["id"], "withdraw")
    assert withdrawn.status_code == 204
    third = await claim(client, world, a.student_a1, a.student_a1b)
    assert third.status_code == 201, third.text

    # Six days later, in a new week: still the same pair's window. Seven days: free.
    clock.now = NOW + timedelta(days=6)
    assert code(await claim(client, world, a.student_a1, a.student_a1b)) == (409, "pair_cooldown")
    clock.now = NOW + timedelta(days=7, seconds=1)
    assert (await claim(client, world, a.student_a1, a.student_a1b)).status_code == 201

    given = (await get(client, world, a.student_a1, "/help/mine"))["given"]
    assert given[0]["status"] == "pending"  # the newest first
    assert sorted(m["status"] for m in given) == ["declined", "pending", "pending"]


async def test_weekly_limit(
    client: httpx.AsyncClient,
    world: World,
    clock: Clock,
    app_engine: AsyncEngine,
    owner_engine: AsyncEngine,
) -> None:
    a = world.a
    await strong_and_behind(client, world)
    behind = [await classmate(world, app_engine, owner_engine, f"Behind {n}") for n in range(3)]
    for student in behind:
        await grade(client, world, student, (30,))

    for helped in (a.student_a1b, behind[0], behind[1]):
        assert (await claim(client, world, a.student_a1, helped)).status_code == 201
    assert code(await claim(client, world, a.student_a1, behind[2])) == (409, "weekly_limit")

    # A declined mark leaves the limit.
    given = (await get(client, world, a.student_a1, "/help/mine"))["given"]
    first = next(m for m in given if m["helped"]["id"] == str(a.student_a1b.id))
    await act(client, world, a.student_a1b, first["id"], "decline")
    assert (await claim(client, world, a.student_a1, behind[2])).status_code == 201

    # Sunday 23:59 local is still this week; Monday 00:00 starts the next one.
    clock.now = MONDAY + timedelta(days=7, minutes=-1)
    assert code(await claim(client, world, a.student_a1, a.student_a1b)) == (409, "weekly_limit")
    clock.now = MONDAY + timedelta(days=7)
    assert (await claim(client, world, a.student_a1, a.student_a1b)).status_code == 201


async def test_parallel_marks_are_counted_one_after_another(
    client: httpx.AsyncClient,
    world: World,
    app_engine: AsyncEngine,
    owner_engine: AsyncEngine,
) -> None:
    a = world.a
    await strong_and_behind(client, world)
    await world.h(client, a.student_a1)  # sign in once, before the race

    same_pair = await asyncio.gather(
        *(claim(client, world, a.student_a1, a.student_a1b) for _ in range(3))
    )
    assert sorted(r.status_code for r in same_pair) == [201, 409, 409]
    assert {r.json()["code"] for r in same_pair if r.status_code == 409} == {"pair_cooldown"}

    behind = [await classmate(world, app_engine, owner_engine, f"Behind {n}") for n in range(3)]
    for student in behind:
        await grade(client, world, student, (30,))
    racing = await asyncio.gather(*(claim(client, world, a.student_a1, s) for s in behind))
    assert sorted(r.status_code for r in racing) == [201, 201, 409]
    assert {r.json()["code"] for r in racing if r.status_code == 409} == {"weekly_limit"}
    assert await marks(app_engine, a.university_id) == 3


# --- deciding ---------------------------------------------------------------------------


async def test_only_the_helped_decides_and_only_once(
    client: httpx.AsyncClient, world: World
) -> None:
    a = world.a
    await strong_and_behind(client, world)
    mark = (await claim(client, world, a.student_a1, a.student_a1b)).json()["id"]

    # The helper, a classmate of another group: as if the mark did not exist.
    for who in (a.student_a1, a.student_a2):
        for action in ("confirm", "decline"):
            assert code(await act(client, world, who, mark, action)) == (404, "not_found")
    assert code(await act(client, world, a.student_a1b, mark, "withdraw")) == (404, "not_found")
    assert code(await act(client, world, a.student_a1b, str(uuid.uuid4()), "confirm")) == (
        404,
        "not_found",
    )
    for who in (a.teacher_x, a.curator_a, a.admin):
        assert (await act(client, world, who, mark, "confirm")).status_code == 403

    assert (await act(client, world, a.student_a1b, mark, "confirm")).status_code == 200
    for action in ("confirm", "decline"):
        assert code(await act(client, world, a.student_a1b, mark, action)) == (
            409,
            "not_pending",
        )
    assert code(await act(client, world, a.student_a1, mark, "withdraw")) == (409, "not_pending")


# --- staff ------------------------------------------------------------------------------


async def test_who_sees_a_group(client: httpx.AsyncClient, world: World, clock: Clock) -> None:
    a, b = world.a, world.b
    assert b is not None
    await strong_and_behind(client, world)
    mark = (await claim(client, world, a.student_a1, a.student_a1b)).json()["id"]
    url = f"/help/groups/{a.group_a1}"

    # The curator, both teachers of CS-21, the dean's office of FIT, the rectorate, the admin.
    for who in (a.curator_a, a.teacher_x, a.teacher_y, a.dean_a, a.rector, a.admin):
        assert [m["id"] for m in await get(client, world, who, url)] == [mark]
    for who in (a.curator_b, a.teacher_z, a.dean_b, b.admin):
        response = await client.get(url, headers=await world.h(client, who))
        assert code(response) == (404, "not_found")
    for who in (a.student_a1, a.student_a1b):
        response = await client.get(url, headers=await world.h(client, who))
        assert response.status_code == 403
    assert await get(client, world, a.teacher_y, f"/help/groups/{a.group_a2}") == []

    # In the spring term, the fall's marks are no longer the current ones.
    clock.now = datetime(2027, 2, 2, 6, 0, tzinfo=UTC)
    assert await get(client, world, a.curator_a, url) == []
    assert await get(client, world, a.student_a1, "/help/mine") == {"given": [], "received": []}
    # No spring grades yet: nobody is strong.
    assert code(await claim(client, world, a.student_a1, a.student_a2)) == (
        422,
        "not_same_group",
    )
    assert code(await claim(client, world, a.student_a1, a.student_a1b)) == (
        422,
        "helper_too_weak",
    )


async def test_revoke(client: httpx.AsyncClient, world: World, app_engine: AsyncEngine) -> None:
    a = world.a
    await strong_and_behind(client, world)
    mark = (await claim(client, world, a.student_a1, a.student_a1b)).json()["id"]
    await act(client, world, a.student_a1b, mark, "confirm")
    assert (await get(client, world, a.student_a1, "/shop"))["help_points"] == 5

    # Sees the group but teaches MATH, not PROG; reads only; does not see the group.
    assert code(await act(client, world, a.teacher_y, mark, "revoke")) == (403, "forbidden")
    for who in (a.dean_a, a.rector, a.student_a1b, a.student_a1):
        assert (await act(client, world, who, mark, "revoke")).status_code == 403
    for who in (a.teacher_z, a.curator_b):
        assert code(await act(client, world, who, mark, "revoke")) == (404, "not_found")

    revoked = await act(client, world, a.teacher_x, mark, "revoke")
    assert revoked.status_code == 200, revoked.text
    assert (revoked.json()["status"], revoked.json()["points"]) == ("revoked", 0)
    state = await get(client, world, a.student_a1, "/shop")
    assert (state["earned"], state["help_points"]) == (5, 0)
    assert code(await act(client, world, a.admin, mark, "revoke")) == (409, "not_revocable")
    async with app_engine.connect() as conn:
        await set_tenant(conn, a.university_id)
        revoked_by = await conn.scalar(
            text("SELECT revoked_by FROM peer_help WHERE id = :id"), {"id": uuid.UUID(mark)}
        )
    assert revoked_by == a.teacher_x.id

    # A revoked mark does not hold the pair; the curator and the admin revoke pending ones.
    for who in (a.curator_a, a.admin):
        fresh = await claim(client, world, a.student_a1, a.student_a1b)
        assert fresh.status_code == 201, fresh.text
        assert (await act(client, world, who, fresh.json()["id"], "revoke")).status_code == 200

    # Declined is final.
    declined = (await claim(client, world, a.student_a1, a.student_a1b)).json()["id"]
    await act(client, world, a.student_a1b, declined, "decline")
    assert code(await act(client, world, a.curator_a, declined, "revoke")) == (
        409,
        "not_revocable",
    )


# --- who may use it ---------------------------------------------------------------------


@pytest.mark.parametrize("who", ["teacher_x", "curator_a", "dean_a", "rector", "admin"])
async def test_staff_have_no_marks_of_their_own(
    client: httpx.AsyncClient, world: World, who: str
) -> None:
    staff = getattr(world.a, who)
    headers = await world.h(client, staff)
    for url in ("/help/suggestions", "/help/mine"):
        assert (await client.get(url, headers=headers)).status_code == 403
    assert (await claim(client, world, staff, world.a.student_a1b)).status_code == 403


async def test_a_group_leader_is_a_student(
    client: httpx.AsyncClient, world: World, app_engine: AsyncEngine, owner_engine: AsyncEngine
) -> None:
    leader = await make_user(app_engine, owner_engine, world.a.university_id, "group_leader")
    assert await get(client, world, leader, "/help/suggestions") == []
    assert code(await claim(client, world, leader, world.a.student_a1b)) == (
        422,
        "not_same_group",
    )


async def test_unauthenticated(client: httpx.AsyncClient) -> None:
    assert (await client.get("/help/mine")).status_code == 401
    assert (await client.get(f"/help/groups/{uuid.uuid4()}")).status_code == 401


# --- another university -----------------------------------------------------------------


async def test_another_university(
    client: httpx.AsyncClient, world: World, app_engine: AsyncEngine
) -> None:
    a, b = world.a, world.b
    assert b is not None
    await strong_and_behind(client, world)
    mark = (await claim(client, world, a.student_a1, a.student_a1b)).json()["id"]

    # The same campus in university B: A's mark is nowhere to be found.
    assert code(await act(client, world, b.student_a1b, mark, "confirm")) == (404, "not_found")
    assert code(await act(client, world, b.admin, mark, "revoke")) == (404, "not_found")
    assert await get(client, world, b.student_a1b, "/help/mine") == {"given": [], "received": []}
    assert await get(client, world, b.admin, f"/help/groups/{b.group_a1}") == []
    assert code(await claim(client, world, b.student_a1, a.student_a1b, b.subj_prog)) == (
        404,
        "not_found",
    )
    assert await marks(app_engine, b.university_id) == 0

    # Under B's tenant, A's rows can be neither seen nor changed.
    async with app_engine.begin() as conn:
        await set_tenant(conn, b.university_id)
        changed = await conn.execute(text("UPDATE peer_help SET status = 'confirmed'"))
        assert changed.rowcount == 0
    with pytest.raises(DBAPIError):  # noqa: PT012  # the transaction around it rolls back
        async with app_engine.begin() as conn:
            await set_tenant(conn, b.university_id)
            await insert(
                conn,
                "peer_help",
                university_id=a.university_id,
                helper_id=a.student_a1.id,
                helped_id=a.student_a1b.id,
                subject_id=a.subj_prog,
            )
    assert await marks(app_engine, a.university_id) == 1


# --- the database holds the rules too ---------------------------------------------------


async def test_the_database_refuses_what_the_code_refuses(
    app_engine: AsyncEngine, world: World
) -> None:
    a, b = world.a, world.b
    assert b is not None
    good = {"helper_id": a.student_a1.id, "helped_id": a.student_a1b.id, "subject_id": a.subj_prog}
    async with app_engine.begin() as conn:
        await set_tenant(conn, a.university_id)
        await insert(conn, "peer_help", **good)

    bad_rows: list[dict[str, Any]] = [
        good | {"helped_id": a.student_a1.id},  # oneself
        good | {"status": "paid"},
        good | {"note": "x" * 201},
        good | {"helped_id": b.student_a1b.id},  # a person of another university
        good | {"subject_id": b.subj_prog},
        good | {"revoked_by": b.admin.id},
    ]
    for values in bad_rows:
        with pytest.raises((IntegrityError, DBAPIError)):  # noqa: PT012
            async with app_engine.begin() as conn:
                await set_tenant(conn, a.university_id)
                await insert(conn, "peer_help", **values)
    assert await marks(app_engine, a.university_id) == 1
