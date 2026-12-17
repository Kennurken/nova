"""Attempt limiting on Redis: fixed windows of failures (sign-in) or requests (public forms).

Keys never contain raw logins or IPs: they are SHA-256 digests. Failures are counted for
unknown logins exactly like for real ones, so the limiter cannot reveal which accounts
exist. If Redis is down, sign-in fails closed (503) instead of running unlimited.

Fail closed also covers a full Redis. The server runs it with `noeviction`
(infra/docker-compose.prod.yml), so when memory is exhausted reads still work and writes
fail. Checking only with reads would then let every guess through: the wrong ones fail on
`record_failure` with 503, the right one succeeds, and that difference is an unlimited
oracle. So `ensure_allowed` writes a probe before any credential is checked.

IPv6 clients are counted per /64, the smallest block a provider hands out: otherwise one
host could rotate through its 2^64 addresses for fresh limits and fill Redis with keys.
"""

import hashlib
import ipaddress
from functools import lru_cache

from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.errors import ApiError
from app.settings import get_settings


@lru_cache
def get_redis() -> "Redis":
    return Redis.from_url(get_settings().redis_url, socket_timeout=2, socket_connect_timeout=2)


def _key(kind: str, *parts: str) -> str:
    digest = hashlib.sha256("\x1f".join(parts).encode()).hexdigest()[:32]
    return f"nova:rl:{kind}:{digest}"


def account_key(scope: str, login: str) -> str:
    return _key("acct", scope, login)


def client_bucket(ip: str) -> str:
    """What limits count by: the IPv4 address, or the /64 network of an IPv6 address."""
    try:
        address = ipaddress.ip_address(ip)
    except ValueError:
        return ip  # "unknown" or a test transport: count as is
    if isinstance(address, ipaddress.IPv6Address):
        if address.ipv4_mapped is not None:
            return str(address.ipv4_mapped)
        return str(ipaddress.IPv6Network((address, 64), strict=False))
    return str(address)


def ip_key(ip: str) -> str:
    return _key("ip", client_bucket(ip))


def totp_key(kind: str, subject: str) -> str:
    return _key("totp", kind, subject)


def public_key(form: str, ip: str) -> str:
    """Requests to a public form (`pilot`, ...) from one IP."""
    return _key("public", form, client_bucket(ip))


_UNAVAILABLE = ApiError(503, "auth_unavailable", "Sign-in is temporarily unavailable")

# Written on every check: a Redis that cannot take writes refuses the attempt up front.
PROBE_KEY = "nova:rl:probe"


async def ensure_allowed(*limits: tuple[str, int]) -> None:
    """Raise 429 if any key already reached its limit of failures, 503 if Redis cannot
    record a failure right now (down or full): checked before the credential, not after."""
    try:
        async with get_redis().pipeline(transaction=False) as pipe:
            pipe.set(PROBE_KEY, b"1", ex=60)
            pipe.mget([key for key, _ in limits])
            _, values = await pipe.execute()
    except RedisError as exc:
        raise _UNAVAILABLE from exc
    for (_, limit), value in zip(limits, values, strict=True):
        if value is not None and int(value) >= limit:
            raise ApiError(429, "too_many_attempts", "Too many attempts, try again later")


async def record_failure(*keys: str) -> None:
    window = get_settings().login_window_seconds
    try:
        async with get_redis().pipeline(transaction=True) as pipe:
            for key in keys:
                pipe.incr(key)
                pipe.expire(key, window, nx=True)
            await pipe.execute()
    except RedisError as exc:
        raise _UNAVAILABLE from exc


async def clear(*keys: str) -> None:
    try:
        await get_redis().delete(*keys)
    except RedisError as exc:
        raise _UNAVAILABLE from exc


async def hit(key: str, limit: int, window_seconds: int) -> None:
    """Count one request against `key`; past `limit` in the window answer 429 + Retry-After.

    Fails closed: without Redis the request is refused (503), never let through unlimited.
    """
    try:
        async with get_redis().pipeline(transaction=True) as pipe:
            pipe.incr(key)
            pipe.expire(key, window_seconds, nx=True)
            pipe.ttl(key)
            count, _, ttl = await pipe.execute()
    except RedisError as exc:
        raise ApiError(503, "service_unavailable", "Temporarily unavailable, try later") from exc
    if int(count) > limit:
        raise ApiError(
            429,
            "rate_limited",
            "Too many requests, try again later",
            headers={"Retry-After": str(max(int(ttl), 1))},
        )
