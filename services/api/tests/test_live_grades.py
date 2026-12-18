"""DF15 against real Postgres and Redis: a saved grade reaches the student's channel only
after commit, a rolled-back one never does, and streams are limited per person.

The stream endpoint itself is not read here: the in-process test client buffers a whole
response, and a stream lasts as long as an access token. Its pieces, `live.relay` among
them, are covered here and in tests/test_live_rules.py.
"""

import asyncio
import json
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import anyio
import httpx
import pytest
from fastapi import FastAPI
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncEngine

from app.auth.deps import Principal, get_tenant_session, session_still_valid
from app.errors import ApiError
from app.grades import live
from app.main import create_app
from app.security import ratelimit
from app.security.tokens import decode_access_token
from tests.auth_helpers import bearer, client_for, sign_in
from tests.test_ratings_api import grade
from tests.test_structure_api import World, make_world


@pytest.fixture
async def world(app_engine: AsyncEngine, owner_engine: AsyncEngine) -> World:
    return await make_world(app_engine, owner_engine, second=False)


@pytest.fixture
async def app(database: object, reset_app_singletons: None) -> AsyncIterator[FastAPI]:
    await ratelimit.get_redis().flushdb()
    yield create_app()
    await ratelimit.get_redis().flushdb()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async for c in client_for(app):
        yield c


async def next_message(pubsub: object, seconds: float = 5.0) -> dict[str, object] | None:
    deadline = asyncio.get_running_loop().time() + seconds
    while asyncio.get_running_loop().time() < deadline:
        message = await pubsub.get_message(ignore_subscribe_messages=True, timeout=0.5)  # type: ignore[attr-defined]
        if message is not None:
            data = message["data"]
            loaded: dict[str, object] = json.loads(data)
            return loaded
    return None


async def test_a_saved_grade_reaches_the_students_channel(
    client: httpx.AsyncClient, world: World
) -> None:
    student = world.a.student_a1
    redis = live.client()
    pubsub = redis.pubsub()
    await pubsub.subscribe(live.channel(world.a.university_id, student.id))
    try:
        await grade(client, world, "student_a1", (64,))
        message = await next_message(pubsub)
    finally:
        await pubsub.aclose()  # type: ignore[no-untyped-call]
        await redis.aclose()
    assert message is not None
    assert message["student_id"] == str(student.id)
    assert message["kind"] == "midterm1"
    assert message["points"] == 64


async def test_nothing_is_announced_before_commit_or_after_rollback(world: World) -> None:
    announced: list[str] = []

    async def announce() -> None:
        announced.append("sent")

    session_of = asynccontextmanager(get_tenant_session)

    async def failed_write() -> None:
        async with session_of(world.a.university_id) as db:
            live.after_commit(db, announce)
            raise RuntimeError("the write failed")

    with pytest.raises(RuntimeError):
        await failed_write()
    assert announced == []

    async with session_of(world.a.university_id) as db:
        live.after_commit(db, announce)
        assert announced == []  # still inside the transaction
    assert announced == ["sent"]


async def test_streams_are_limited_per_person(database: object) -> None:
    redis = live.client()
    me, other = uuid.uuid4(), uuid.uuid4()
    try:
        for _ in range(live.MAX_STREAMS):
            await live.open_stream(redis, me, 60)
        with pytest.raises(ApiError) as refused:
            await live.open_stream(redis, me, 60)
        assert refused.value.status_code == 429
        await live.open_stream(redis, other, 60)  # someone else is not affected
        await live.close_stream(redis, me)
        await live.open_stream(redis, me, 60)  # a closed stream frees its place
    finally:
        await redis.delete(f"nova:live:streams:{me}", f"nova:live:streams:{other}")
        await redis.aclose()


async def test_the_stream_counter_ttl_survives_refusals_and_stale_keys(database: object) -> None:
    redis = live.client()
    me = uuid.uuid4()
    key = f"nova:live:streams:{me}"
    try:
        for _ in range(live.MAX_STREAMS):
            await live.open_stream(redis, me, 3600)
        before = await redis.ttl(key)
        assert before > 3600  # NX gave the fresh key a TTL
        with pytest.raises(ApiError):
            await live.open_stream(redis, me, 5)  # refused with a short token
        assert await redis.ttl(key) >= before - 1
        assert await redis.get(key) == str(live.MAX_STREAMS).encode()

        await redis.delete(key)  # the counter faded while streams were open
        await live.close_stream(redis, me)
        assert await redis.exists(key) == 0  # no -1 left behind without a TTL

        await live.open_stream(redis, me, 60)
        await live.open_stream(redis, me, 60)
        await live.close_stream(redis, me)
        assert await redis.get(key) == b"1"  # still one open: the key stays
        await live.close_stream(redis, me)
        assert await redis.exists(key) == 0  # back to zero: gone
    finally:
        await redis.delete(key)
        await redis.aclose()


async def subscribers(redis: Redis, name: str) -> int:
    """PUBSUB NUMSUB of one channel."""
    return sum(int(count) for _, count in await redis.pubsub_numsub(name))


async def test_a_client_going_away_releases_the_counter_and_the_subscription(
    database: object,
) -> None:
    me = uuid.uuid4()
    key = f"nova:live:streams:{me}"
    name = live.channel(uuid.uuid4(), me)
    probe = live.client()
    redis = live.client()  # the stream's own connection, closed by the stream
    try:
        await live.open_stream(redis, me, 60)
        assert await probe.get(key) == b"1"
        chunks: list[str] = []
        # Starlette cancels the response's scope when the client disconnects.
        with anyio.CancelScope() as scope:
            async for chunk in live.relay(redis, me, name, lifetime=60):
                chunks.append(chunk)
                assert await subscribers(probe, name) == 1
                scope.cancel()
        assert scope.cancelled_caught
        assert chunks == [": connected\n\n"]
        assert await probe.exists(key) == 0  # not held until the TTL
        assert await subscribers(probe, name) == 0
    finally:
        await probe.delete(key)
        await probe.aclose()


async def test_only_students_open_the_stream(client: httpx.AsyncClient, world: World) -> None:
    for who in ("teacher_x", "curator_a", "admin"):
        response = await client.get(
            "/grades/live", headers=await world.h(client, getattr(world.a, who))
        )
        assert response.status_code == 403, who


async def test_a_revoked_session_is_no_longer_valid_for_a_stream(
    client: httpx.AsyncClient, world: World
) -> None:
    student = world.a.student_a1
    tokens = await sign_in(client, student)
    claims = decode_access_token(tokens["access_token"])
    assert claims.expires_at is not None  # the stream never outlives the token
    me = Principal(
        kind=claims.kind,
        account_id=student.id,
        session_id=claims.session_id,
        university_id=world.a.university_id,
        role="student",
        login=student.login,
        token_expires_at=claims.expires_at,
    )
    assert await session_still_valid(me)
    response = await client.post("/auth/logout", headers=bearer(tokens))
    assert response.status_code == 204
    assert not await session_still_valid(me)
