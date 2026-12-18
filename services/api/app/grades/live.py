"""Live grades (DF15): a student sees a new grade without reloading the page.

A grade write registers a callback on its session (`after_commit`); the tenant session
runs it only once the transaction has committed, so a grade that rolled back is never
announced. The callback publishes the grade to the student's Redis channel, and
`GET /grades/live` relays that channel to the student as server-sent events.

Redis pub/sub instead of an in-process queue: it works with several API processes.
Delivery is best effort: if Redis is down the grade is still saved, the student sees it
on the next load, and the write does not fail.

A stream ends when the access token that opened it expires, and at every ping it checks
that the session is still valid: a revoked session or a switched-off account stops
listening within `PING_SECONDS`. The client reconnects with a fresh token.

When the client goes away, Starlette cancels the response with an anyio cancel scope,
and that scope cancels every later await too: cleanup runs shielded, under a time limit
(`CLEANUP_SECONDS`), or the stream counter and the Redis connection would leak.
"""

import asyncio
import logging
import time
import uuid
from collections.abc import AsyncGenerator, AsyncIterator, Awaitable, Callable
from contextlib import aclosing
from typing import Final, cast

import anyio
from redis.asyncio import Redis
from redis.exceptions import RedisError
from sqlalchemy.ext.asyncio import AsyncSession

from app.errors import ApiError
from app.settings import get_settings

log = logging.getLogger(__name__)

PING_SECONDS: Final = 20.0
MAX_STREAMS: Final = 3  # open streams per person: a few tabs, not a flood
CLEANUP_SECONDS: Final = 2.0  # per cleanup step: a hung Redis must not hold the task
_AFTER_COMMIT: Final = "nova_after_commit"


Callback = Callable[[], Awaitable[None]]


def too_many() -> ApiError:
    """A fresh error per refusal: a shared instance would mix the tracebacks of
    concurrent requests."""
    return ApiError(429, "too_many_streams", "Too many open live streams")


def client() -> Redis:
    """A connection of its own: a stream waits up to `PING_SECONDS` for a message, longer
    than the short socket timeout of the attempt limiter's client."""
    return Redis.from_url(get_settings().redis_url, socket_connect_timeout=2)


def channel(university_id: uuid.UUID, student_id: uuid.UUID) -> str:
    return f"nova:live:grades:{university_id}:{student_id}"


def _streams_key(account_id: uuid.UUID) -> str:
    return f"nova:live:streams:{account_id}"


def after_commit(session: AsyncSession, callback: Callback) -> None:
    """Run `callback` after `session`'s transaction commits (see `run_after_commit`)."""
    session.info.setdefault(_AFTER_COMMIT, []).append(callback)


async def run_after_commit(session: AsyncSession) -> None:
    """Call once the transaction has committed. Callbacks never fail the request."""
    callbacks: list[Callback] = session.info.pop(_AFTER_COMMIT, [])
    for callback in callbacks:
        try:
            await callback()
        except Exception:  # the data is committed; delivery is best effort
            log.warning("after-commit callback failed", exc_info=True)


def discard_after_commit(session: AsyncSession) -> None:
    """The transaction rolled back: nothing it registered may run."""
    session.info.pop(_AFTER_COMMIT, None)


async def publish(university_id: uuid.UUID, student_id: uuid.UUID, data: str) -> None:
    redis = client()
    try:
        await redis.publish(channel(university_id, student_id), data)
    except RedisError:
        log.warning("live grade not published", exc_info=True)
    finally:
        await redis.aclose()


async def cleanup(step: Awaitable[object], what: str) -> None:
    """Finish `step` even while the stream is being cancelled, within `CLEANUP_SECONDS`.

    Cleanup never raises a Redis failure: the stream is over either way.
    """
    with anyio.move_on_after(CLEANUP_SECONDS, shield=True) as scope:
        try:
            await step
        except RedisError:
            log.warning("live stream cleanup failed: %s", what, exc_info=True)
    if scope.cancelled_caught:
        log.warning("live stream cleanup timed out: %s", what)


def frame(event: str, data: str) -> str:
    """One server-sent event. `data` is one line of JSON, so it needs no splitting."""
    return f"event: {event}\ndata: {data}\n\n"


# The stream counter changes in one script each, so no command of another request runs
# between its steps (a DEL after a parallel INCR would let a stream past the limit).
# KEYS[1] the counter; ARGV[1] its TTL; ARGV[2] the limit. Returns the count with this
# stream, or 0 when it is refused. Redis treats a key without a TTL as never expiring,
# so `GT` alone would never set one on the fresh key INCR just made: `NX` sets the
# first, `GT` only extends it, and a refusal leaves the TTL alone.
OPEN_SCRIPT: Final = """
local count = redis.call('INCR', KEYS[1])
if count > tonumber(ARGV[2]) then
  redis.call('DECR', KEYS[1])
  return 0
end
redis.call('EXPIRE', KEYS[1], ARGV[1], 'NX')
redis.call('EXPIRE', KEYS[1], ARGV[1], 'GT')
return count
"""
# KEYS[1] the counter. DECR on an expired key would create it at -1 with no TTL, a key
# that never fades: at zero or below it is deleted.
CLOSE_SCRIPT: Final = """
local count = redis.call('DECR', KEYS[1])
if count <= 0 then
  redis.call('DEL', KEYS[1])
end
return count
"""


async def open_stream(redis: Redis, account_id: uuid.UUID, ttl_seconds: int) -> None:
    """Count a new stream of `account_id`, or refuse it past `MAX_STREAMS`.

    A crashed process never decrements, so the counter fades one stream lifetime after
    the last accepted stream. Its TTL only grows: a refusal leaves it alone, and an
    accepted stream with a short token cannot cut the life of a longer one.
    """
    reply = redis.eval(OPEN_SCRIPT, 1, _streams_key(account_id), ttl_seconds + 60, MAX_STREAMS)
    if int(await cast(Awaitable[int], reply)) == 0:
        raise too_many()


async def close_stream(redis: Redis, account_id: uuid.UUID) -> None:
    try:
        await cast(Awaitable[int], redis.eval(CLOSE_SCRIPT, 1, _streams_key(account_id)))
    except RedisError:
        log.warning("live stream counter not decremented", exc_info=True)


async def events(
    redis: Redis,
    name: str,
    lifetime: float,
    ping: float = PING_SECONDS,
    still_valid: Callable[[], Awaitable[bool]] | None = None,
) -> AsyncGenerator[str]:
    """Server-sent event frames from Redis channel `name` until `lifetime` seconds pass.

    It subscribes before the first frame (": connected"), so a grade published after the
    client sees that frame is never missed.
    """
    pubsub = redis.pubsub()
    await pubsub.subscribe(name)
    try:
        yield ": connected\n\n"
        deadline = time.monotonic() + lifetime
        next_ping = time.monotonic() + ping
        while (now := time.monotonic()) < deadline:
            wait = max(0.0, min(next_ping, deadline) - now)
            message = await pubsub.get_message(ignore_subscribe_messages=True, timeout=wait)
            if message is not None and message.get("type") == "message":
                data = message["data"]
                yield frame("grade", data.decode() if isinstance(data, bytes) else str(data))
            if time.monotonic() >= next_ping:
                if still_valid is not None and not await still_valid():
                    return  # signed out or switched off meanwhile: stop listening
                yield ": ping\n\n"
                next_ping = time.monotonic() + ping
            await asyncio.sleep(0)
    finally:
        await cleanup(pubsub.unsubscribe(name), "unsubscribe")
        closing = pubsub.aclose()  # type: ignore[no-untyped-call]  # untyped in redis-py
        await cleanup(closing, "close the subscription")


async def relay(
    redis: Redis,
    account_id: uuid.UUID,
    name: str,
    lifetime: float,
    still_valid: Callable[[], Awaitable[bool]] | None = None,
) -> AsyncIterator[str]:
    """`events` of a stream `open_stream` counted. However the stream ends (its lifetime,
    a closed session, the client going away), it gives back its place in the counter and
    closes `redis`, the stream's own connection."""
    try:
        async with aclosing(events(redis, name, lifetime, still_valid=still_valid)) as stream:
            async for chunk in stream:
                yield chunk
    finally:
        await cleanup(close_stream(redis, account_id), "release the stream counter")
        await cleanup(redis.aclose(), "close the connection")
