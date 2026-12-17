"""Attempt limiting on Redis: fixed windows of failures (sign-in) or requests (public forms).

Keys never contain raw logins or IPs: they are SHA-256 digests. Failures are counted for
unknown logins exactly like for real ones, so the limiter cannot reveal which accounts
exist. If Redis is down, sign-in fails closed (503) instead of running unlimited.

Sign-in counters are reserved, not recorded after the fact: `ensure_allowed` counts the
attempt before the password or code is checked, and a success gives it back (`succeeded`).
Fail closed then also covers a full Redis (the server runs it with `noeviction`, see
infra/docker-compose.prod.yml): a Redis that cannot take the write refuses the attempt
before any credential is evaluated. Counting failures afterwards would turn a full Redis
into an oracle: wrong guesses 503 on the write, the right one 200, without a limit.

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

# Give one reserved attempt back, but never resurrect an expired key: a bare DECR on a
# missing key would create -1 with no expiry, a permanent extra attempt.
_REFUND = """
if redis.call('EXISTS', KEYS[1]) == 1 then return redis.call('DECR', KEYS[1]) end
return 0
"""


# Check every key, then reserve on all of them, in one atomic step. A key already at its
# limit reserves nothing: an attempt refused for the IP must not also count against the
# account (that would let a blocked IP keep someone else's account locked).
_RESERVE = """
for i, key in ipairs(KEYS) do
  if tonumber(redis.call('GET', key) or '0') >= tonumber(ARGV[i + 1]) then return i end
end
for _, key in ipairs(KEYS) do
  redis.call('INCR', key)
  redis.call('EXPIRE', key, ARGV[1], 'NX')
end
return 0
"""


async def ensure_allowed(*limits: tuple[str, int]) -> None:
    """Reserve one attempt on every key before the credential is checked.

    429 if a key already reached its limit in the window (nothing is reserved then), 503
    if Redis cannot count (down or full). The reservation stands as a failure unless
    `succeeded` gives it back.
    """
    window = get_settings().login_window_seconds
    keys = [key for key, _ in limits]
    try:
        over = await get_redis().eval(
            _RESERVE, len(keys), *keys, window, *(limit for _, limit in limits)
        )
    except RedisError as exc:
        raise _UNAVAILABLE from exc
    if int(over):
        raise ApiError(429, "too_many_attempts", "Too many attempts, try again later")


async def succeeded(*, clear: tuple[str, ...] = (), refund: tuple[str, ...] = ()) -> None:
    """After a valid credential: drop `clear` keys, give one attempt back on `refund` keys.

    Per-account keys are cleared (the owner proved who they are). Per-IP keys are only
    refunded: clearing them would let anyone reset the IP limit by signing in to their own
    account, while not refunding would lock a classroom behind one NAT after 50 sign-ins.
    """
    try:
        if clear:
            await get_redis().delete(*clear)
        for key in refund:
            await get_redis().eval(_REFUND, 1, key)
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
