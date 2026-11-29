"""The client's IP address, also behind Cloudflare (LND-080).

Every limit by IP (sign-in, the public forms) and every audit row needs the address of
the person, not of the proxy in front of the API. Behind Cloudflare all requests come
from Cloudflare's addresses, and the person's address is in `CF-Connecting-IP`.

That header is trusted only when both hold:

- `TRUSTED_PROXY=cloudflare` is set (the default is `none`: no header is trusted);
- the TCP peer is inside Cloudflare's published networks (`CLOUDFLARE_NETWORKS`).

Otherwise anyone could send `CF-Connecting-IP: <random>` straight to the API and get a
fresh rate limit with every request. If another reverse proxy sits between Cloudflare and
the API, the peer is that proxy and the header is ignored: such a setup must pass the
Cloudflare peer through (e.g. the PROXY protocol), not widen this list.
"""

import ipaddress
from collections.abc import Iterable, Mapping
from functools import lru_cache
from typing import Final

from app.settings import get_settings

Network = ipaddress.IPv4Network | ipaddress.IPv6Network
Address = ipaddress.IPv4Address | ipaddress.IPv6Address

CF_HEADER: Final = "cf-connecting-ip"


def _address(value: str | None) -> Address | None:
    if not value:
        return None
    try:
        address = ipaddress.ip_address(value.strip())
    except ValueError:
        return None
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
        return address.ipv4_mapped  # "::ffff:1.2.3.4" on a dual-stack socket is 1.2.3.4
    return address


@lru_cache(maxsize=8)
def _networks(cidrs: tuple[str, ...]) -> tuple[Network, ...]:
    return tuple(ipaddress.ip_network(c, strict=True) for c in cidrs)


def resolve(
    peer: str | None,
    headers: Mapping[str, str],
    *,
    trusted_proxy: str,
    networks: Iterable[str],
) -> str | None:
    """The client's address: the TCP peer, or `CF-Connecting-IP` from a Cloudflare peer."""
    peer_address = _address(peer)
    if peer_address is None:
        return peer  # not an IP (e.g. a test transport): pass through as is
    from_cloudflare = trusted_proxy == "cloudflare" and any(
        peer_address in network for network in _networks(tuple(networks))
    )
    if from_cloudflare:
        forwarded = _address(headers.get(CF_HEADER))
        if forwarded is not None:
            return str(forwarded)
    return str(peer_address)


def client_ip(peer: str | None, headers: Mapping[str, str]) -> str | None:
    settings = get_settings()
    return resolve(
        peer,
        headers,
        trusted_proxy=settings.trusted_proxy,
        networks=settings.cloudflare_networks,
    )
