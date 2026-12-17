"""DF15 pieces that need no database or Redis: frames, after-commit callbacks, the stream
loop over a fake subscription."""

import json
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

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
