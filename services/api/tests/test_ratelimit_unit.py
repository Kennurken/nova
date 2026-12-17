"""Limiter behaviour that needs no live Redis: a full Redis fails closed, IPv6 by /64."""

from types import TracebackType
from typing import Any

import pytest
from redis.exceptions import ResponseError

from app.errors import ApiError
from app.security import ratelimit

OOM = "OOM command not allowed when used memory > 'maxmemory'."


class _FullPipeline:
    """A pipeline against a Redis at maxmemory with noeviction: writes fail, reads work."""

    def __init__(self) -> None:
        self.commands: list[str] = []

    async def __aenter__(self) -> "_FullPipeline":
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        return None

    def set(self, *_: Any, **__: Any) -> None:
        self.commands.append("set")

    def mget(self, *_: Any) -> None:
        self.commands.append("mget")

    async def execute(self) -> list[Any]:
        if "set" in self.commands:
            raise ResponseError(OOM)
        return [None]


class _FullRedis:
    def pipeline(self, transaction: bool = True) -> _FullPipeline:
        return _FullPipeline()


async def test_full_redis_refuses_the_attempt_before_the_credential(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Reads alone would pass here and the password would be checked; the probe write
    # makes the check itself fail, so right and wrong guesses look the same: 503.
    monkeypatch.setattr(ratelimit, "get_redis", lambda: _FullRedis())
    with pytest.raises(ApiError) as caught:
        await ratelimit.ensure_allowed(("nova:rl:acct:x", 10), ("nova:rl:ip:y", 50))
    assert caught.value.status_code == 503
    assert caught.value.code == "auth_unavailable"


@pytest.mark.parametrize(
    ("ip", "bucket"),
    [
        ("203.0.113.7", "203.0.113.7"),
        ("2001:db8:1:2:aaaa::1", "2001:db8:1:2::/64"),
        ("2001:db8:1:2:ffff:ffff:ffff:ffff", "2001:db8:1:2::/64"),
        ("::ffff:203.0.113.7", "203.0.113.7"),
        ("unknown", "unknown"),
    ],
)
def test_client_bucket(ip: str, bucket: str) -> None:
    assert ratelimit.client_bucket(ip) == bucket


def test_one_ipv6_host_cannot_rotate_into_fresh_limits() -> None:
    first = ratelimit.ip_key("2001:db8:1:2::1")
    assert ratelimit.ip_key("2001:db8:1:2:dead:beef:0:1") == first
    assert ratelimit.ip_key("2001:db8:1:3::1") != first
    assert ratelimit.public_key("pilot", "2001:db8:1:2::1") == ratelimit.public_key(
        "pilot", "2001:db8:1:2::ffff"
    )
