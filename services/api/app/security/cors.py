"""Cross-origin access for the web app (DF8).

The web app lives on its own origin (for example the Vercel demo) and calls the API with
a bearer token in `Authorization`. No cookies cross origins, so credentials stay off and
the allow-list is exact: no wildcard, no regex, no reflection of whatever Origin arrives.
An empty list (the default) installs nothing and the API answers same-origin only.
"""

from urllib.parse import urlsplit

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

# Headers the web client actually sends. Anything else is refused at preflight.
ALLOWED_HEADERS = ("Authorization", "Content-Type", "Accept-Language", "Idempotency-Key")
ALLOWED_METHODS = ("GET", "POST", "PUT", "PATCH", "DELETE")
# Browsers cap this anyway (Chromium at 2 h); 10 min keeps a changed list from lingering.
PREFLIGHT_MAX_AGE_SECONDS = 600

_LOCAL_HOSTS = frozenset({"localhost", "127.0.0.1"})


def parse_origins(raw: str) -> tuple[str, ...]:
    """Split a comma-separated `CORS_ORIGINS` value and reject anything but plain origins.

    Plain origin: scheme and host (and port), nothing after it. `https` is required
    except for localhost, so a typo cannot open the API to a plaintext site.
    """
    origins: list[str] = []
    for item in raw.split(","):
        origin = item.strip().rstrip("/")
        if not origin:
            continue
        if "*" in origin:
            raise ValueError("CORS_ORIGINS: wildcards are not allowed, list each origin")
        parts = urlsplit(origin)
        if parts.path or parts.query or parts.fragment or parts.username or not parts.hostname:
            raise ValueError(f"CORS_ORIGINS: {origin!r} is not a plain origin")
        local = parts.hostname in _LOCAL_HOSTS
        if parts.scheme != "https" and not (local and parts.scheme == "http"):
            raise ValueError(f"CORS_ORIGINS: {origin!r} must use https")
        origins.append(origin.lower())
    return tuple(dict.fromkeys(origins))


def install_cors(app: FastAPI, origins: tuple[str, ...]) -> None:
    if not origins:
        return
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(origins),
        allow_credentials=False,
        allow_methods=list(ALLOWED_METHODS),
        allow_headers=list(ALLOWED_HEADERS),
        expose_headers=["Retry-After"],
        max_age=PREFLIGHT_MAX_AGE_SECONDS,
    )
