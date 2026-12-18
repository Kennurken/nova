"""DF15 pieces that need no database or Redis: frames, after-commit callbacks, the stream
loop over a fake subscription."""

import json
import uuid
from typing import Any

import anyio
import anyio.lowlevel
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import ApiError
from app.grades import live


class FakePubSub:
    def __init__(self, messages: list[dict[str, Any] | None]) -> None:
        self.messages = messages
        self.subscribed: list[str] = []
        self.closed = False

    async def subscribe(self, name: str) -> None:
        self.subscribed.append(name)

    async def unsubscribe(self, name: str) -> None:
        self.subscribed.remove(name)

    async def aclose(self) -> None:
        self.closed = True

    async def get_message(
        self,
        ignore_subscribe_messages: bool,
        timeout: float,  # noqa: ASYNC109  # mirrors redis-py's signature
    ) -> dict[str, Any] | None:
        return self.messages.pop(0) if self.messages else None


class FakeRedis:
    def __init__(self, pubsub: FakePubSub) -> None:
        self._pubsub = pubsub

    def pubsub(self) -> FakePubSub:
        return self._pubsub


class FakeCounter:
    """The two counter scripts run as Redis 7 would run them: INCR/DECR on a missing key
    start at 0 and leave it without a TTL; `EXPIRE GT` treats no TTL as infinite. The
    scripts themselves run against real Redis in tests/test_live_grades.py."""

    def __init__(self) -> None:
        self.values: dict[str, int] = {}
        self.ttls: dict[str, int] = {}

    async def eval(self, script: str, numkeys: int, key: str, *args: int) -> int:
        assert numkeys == 1
        if script == live.OPEN_SCRIPT:
            ttl, limit = args
            count = self._add(key, 1)
            if count > limit:
                self._add(key, -1)
                return 0
            if key not in self.ttls or ttl > self.ttls[key]:  # NX, then GT
                self.ttls[key] = ttl
            return count
        assert script == live.CLOSE_SCRIPT
        count = self._add(key, -1)
        if count <= 0:
            self.expire_now(key)
        return count

    def _add(self, key: str, step: int) -> int:
        self.values[key] = self.values.get(key, 0) + step
        return self.values[key]

    def expire_now(self, key: str) -> None:
        self.values.pop(key, None)
        self.ttls.pop(key, None)


async def test_a_refused_stream_leaves_the_counter_ttl_alone() -> None:
    redis, me = FakeCounter(), uuid.uuid4()
    key = live._streams_key(me)
    for _ in range(live.MAX_STREAMS):
        await live.open_stream(redis, me, 3600)  # type: ignore[arg-type]
    assert redis.ttls[key] == 3600 + 60  # NX set it on the fresh key
    with pytest.raises(ApiError) as refused:
        await live.open_stream(redis, me, 5)  # type: ignore[arg-type]  # a short token
    assert refused.value.status_code == 429
    assert redis.values[key] == live.MAX_STREAMS
    assert redis.ttls[key] == 3600 + 60


async def test_an_accepted_stream_only_extends_the_counter_ttl() -> None:
    redis, me = FakeCounter(), uuid.uuid4()
    key = live._streams_key(me)
    await live.open_stream(redis, me, 600)  # type: ignore[arg-type]
    await live.open_stream(redis, me, 5)  # type: ignore[arg-type]
    assert redis.ttls[key] == 600 + 60
    await live.open_stream(redis, me, 1200)  # type: ignore[arg-type]
    assert redis.ttls[key] == 1200 + 60


async def test_closing_on_an_expired_counter_leaves_no_negative_key() -> None:
    redis, me = FakeCounter(), uuid.uuid4()
    key = live._streams_key(me)
    await live.open_stream(redis, me, 60)  # type: ignore[arg-type]
    redis.expire_now(key)  # the counter faded while the stream was still open
    await live.close_stream(redis, me)  # type: ignore[arg-type]
    assert key not in redis.values
    await live.close_stream(redis, uuid.uuid4())  # type: ignore[arg-type]  # never opened
    assert redis.values == {}
    await live.open_stream(redis, me, 60)  # type: ignore[arg-type]
    await live.close_stream(redis, me)  # type: ignore[arg-type]  # back to zero: gone
    assert key not in redis.values


async def test_each_refusal_is_a_fresh_error() -> None:
    redis, me = FakeCounter(), uuid.uuid4()
    for _ in range(live.MAX_STREAMS):
        await live.open_stream(redis, me, 60)  # type: ignore[arg-type]
    errors: list[ApiError] = []
    for _ in range(2):
        with pytest.raises(ApiError) as refused:
            await live.open_stream(redis, me, 60)  # type: ignore[arg-type]
        errors.append(refused.value)
    assert errors[0] is not errors[1]
    assert errors[0].status_code == errors[1].status_code == 429


def test_a_frame_is_one_named_event() -> None:
    data = json.dumps({"id": "g1", "points": 90})
    assert live.frame("grade", data) == f"event: grade\ndata: {data}\n\n"


async def test_callbacks_run_once_after_commit_and_never_after_rollback() -> None:
    session = AsyncSession()
    calls: list[str] = []

    async def first() -> None:
        calls.append("first")

    async def broken() -> None:
        raise RuntimeError("redis is down")

    async def last() -> None:
        calls.append("last")

    for callback in (first, broken, last):
        live.after_commit(session, callback)
    await live.run_after_commit(session)  # a failing one does not stop the rest
    await live.run_after_commit(session)  # and nothing runs twice
    assert calls == ["first", "last"]

    live.after_commit(session, first)
    live.discard_after_commit(session)
    await live.run_after_commit(session)
    assert calls == ["first", "last"]


async def test_the_stream_relays_messages_and_closes_its_subscription() -> None:
    pubsub = FakePubSub([{"type": "message", "data": b'{"points": 77}'}, None])
    chunks = [
        c
        async for c in live.events(
            FakeRedis(pubsub),  # type: ignore[arg-type]
            "nova:live:grades:u:s",
            lifetime=0.05,
            ping=0.01,
        )
    ]
    assert chunks[0] == ": connected\n\n"
    assert 'event: grade\ndata: {"points": 77}\n\n' in chunks
    assert ": ping\n\n" in chunks
    assert pubsub.subscribed == []
    assert pubsub.closed


async def test_the_stream_stops_once_the_session_is_no_longer_valid() -> None:
    pubsub = FakePubSub([])
    checks: list[bool] = [True, False]

    async def still_valid() -> bool:
        return checks.pop(0)

    chunks = [
        c
        async for c in live.events(
            FakeRedis(pubsub),  # type: ignore[arg-type]
            "nova:live:grades:u:s",
            lifetime=60,
            ping=0.01,
            still_valid=still_valid,
        )
    ]
    assert chunks == [": connected\n\n", ": ping\n\n"]  # the second check ended it
    assert pubsub.closed


class SlowPubSub(FakePubSub):
    """Like Redis, every call goes back to the event loop, where a cancelled scope strikes
    again; `hang` makes unsubscribing never finish, as with a Redis that stopped answering."""

    def __init__(self, hang: bool = False) -> None:
        super().__init__([])
        self.hang = hang

    async def subscribe(self, name: str) -> None:
        await anyio.lowlevel.checkpoint()
        await super().subscribe(name)

    async def unsubscribe(self, name: str) -> None:
        await anyio.sleep(3600 if self.hang else 0)
        await super().unsubscribe(name)

    async def aclose(self) -> None:
        await anyio.lowlevel.checkpoint()
        await super().aclose()

    async def get_message(
        self,
        ignore_subscribe_messages: bool,
        timeout: float,  # noqa: ASYNC109  # mirrors redis-py's signature
    ) -> dict[str, Any] | None:
        await anyio.sleep(timeout)
        return None


class StreamRedis(FakeCounter):
    """The stream's own connection: a counter, a subscription and a close."""

    def __init__(self, pubsub: SlowPubSub) -> None:
        super().__init__()
        self._pubsub = pubsub
        self.closed = False

    def pubsub(self) -> SlowPubSub:
        return self._pubsub

    async def eval(self, script: str, numkeys: int, key: str, *args: int) -> int:
        await anyio.lowlevel.checkpoint()
        return await super().eval(script, numkeys, key, *args)

    async def aclose(self) -> None:
        await anyio.lowlevel.checkpoint()
        self.closed = True


async def read_first_frame_then_go_away(redis: StreamRedis, me: uuid.UUID) -> list[str]:
    """What Starlette does when the client disconnects: cancel the scope the response
    runs in, while the stream waits for the next message."""
    chunks: list[str] = []
    with anyio.CancelScope() as scope:
        async for chunk in live.relay(redis, me, "nova:live:grades:u:s", lifetime=60):  # type: ignore[arg-type]
            chunks.append(chunk)
            scope.cancel()
    assert scope.cancelled_caught
    return chunks


async def test_a_client_going_away_releases_the_stream() -> None:
    pubsub = SlowPubSub()
    redis, me = StreamRedis(pubsub), uuid.uuid4()
    await live.open_stream(redis, me, 60)  # type: ignore[arg-type]
    assert redis.values == {live._streams_key(me): 1}

    assert await read_first_frame_then_go_away(redis, me) == [": connected\n\n"]
    assert redis.values == {}  # the place is free again, not held until the TTL
    assert pubsub.subscribed == []
    assert pubsub.closed
    assert redis.closed


async def test_a_hung_redis_cannot_hold_the_cleanup(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(live, "CLEANUP_SECONDS", 0.05)
    pubsub = SlowPubSub(hang=True)
    redis, me = StreamRedis(pubsub), uuid.uuid4()
    await live.open_stream(redis, me, 60)  # type: ignore[arg-type]

    with anyio.fail_after(5):
        await read_first_frame_then_go_away(redis, me)
    assert pubsub.subscribed == ["nova:live:grades:u:s"]  # unsubscribing gave up
    assert pubsub.closed  # and the rest still ran
    assert redis.values == {}
    assert redis.closed
