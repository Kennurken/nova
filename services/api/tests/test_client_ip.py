"""The client IP behind Cloudflare (LND-080): pure, no database."""

import ipaddress

import pytest
from starlette.requests import Request

from app.auth.realm import ClientInfo
from app.security.client_ip import resolve
from app.security.cloudflare import CLOUDFLARE_NETWORKS
from app.settings import get_settings

CF_PEER = "172.64.1.10"  # inside 172.64.0.0/13
CF_PEER_V6 = "2606:4700::1"
PERSON = "203.0.113.50"
ATTACKER = "198.51.100.7"


def cf(peer: str | None, header: str | None, mode: str = "cloudflare") -> str | None:
    headers = {"cf-connecting-ip": header} if header is not None else {}
    return resolve(peer, headers, trusted_proxy=mode, networks=CLOUDFLARE_NETWORKS)


def test_the_header_is_used_only_from_a_cloudflare_peer() -> None:
    assert cf(CF_PEER, PERSON) == PERSON
    assert cf(CF_PEER_V6, PERSON) == PERSON
    assert cf(CF_PEER, "2001:db8::5") == "2001:db8::5"


def test_a_spoofed_header_from_anywhere_else_is_ignored() -> None:
    # Straight to the API, past Cloudflare: a new header would mean a new rate limit.
    assert cf(ATTACKER, PERSON) == ATTACKER
    assert cf("172.72.0.1", PERSON) == "172.72.0.1"  # just outside 172.64.0.0/13


def test_off_by_default_mode_trusts_nothing() -> None:
    assert get_settings().trusted_proxy == "none"
    assert cf(CF_PEER, PERSON, mode="none") == CF_PEER


@pytest.mark.parametrize("header", ["", "   ", "not-an-ip", "1.2.3.4, 5.6.7.8", "999.1.1.1"])
def test_a_broken_header_falls_back_to_the_peer(header: str) -> None:
    assert cf(CF_PEER, header) == CF_PEER


def test_ipv4_mapped_peers_count_as_ipv4() -> None:
    assert cf(f"::ffff:{CF_PEER}", PERSON) == PERSON
    assert cf(f"::ffff:{ATTACKER}", PERSON) == ATTACKER


def test_a_non_ip_peer_passes_through() -> None:
    assert cf("testclient", PERSON) == "testclient"
    assert cf(None, PERSON) is None


def test_the_network_list_is_valid() -> None:
    for cidr in CLOUDFLARE_NETWORKS:
        ipaddress.ip_network(cidr, strict=True)


def _request(peer: str, headers: dict[str, str]) -> Request:
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/",
            "headers": [(k.encode(), v.encode()) for k, v in headers.items()],
            "client": (peer, 443),
        }
    )


def test_client_info_follows_the_setting(monkeypatch: pytest.MonkeyPatch) -> None:
    request = _request(CF_PEER, {"cf-connecting-ip": PERSON, "user-agent": "x" * 400})
    assert ClientInfo.of(request).ip == CF_PEER  # default: no header trusted
    monkeypatch.setenv("TRUSTED_PROXY", "cloudflare")
    get_settings.cache_clear()
    try:
        info = ClientInfo.of(request)
        assert info.ip == PERSON
        assert info.user_agent == "x" * 300
        assert ClientInfo.of(_request(ATTACKER, {"cf-connecting-ip": PERSON})).ip == ATTACKER
    finally:
        monkeypatch.delenv("TRUSTED_PROXY")
        get_settings.cache_clear()
