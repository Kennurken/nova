"""Cross-origin access (DF8): exact allow-list, no credentials, nothing on by default."""

import httpx
import pytest
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.main import create_app
from app.security.cors import install_cors, parse_origins
from app.settings import Settings

WEB = "https://nova-demo-delta.vercel.app"


def test_parse_origins_splits_trims_and_dedupes() -> None:
    raw = f" {WEB}/ , http://localhost:5173,{WEB.upper()} ,, "
    assert parse_origins(raw) == (WEB, "http://localhost:5173")


def test_parse_origins_empty_means_none() -> None:
    assert parse_origins("") == ()


@pytest.mark.parametrize(
    "bad",
    [
        "*",
        "https://*.vercel.app",
        "http://nova.example.kz",  # plaintext outside localhost
        "https://nova.example.kz/app",  # a path is not an origin
        "https://nova.example.kz?x=1",
        "https://user@nova.example.kz",
        "nova.example.kz",  # no scheme
        "javascript:alert(1)",
    ],
)
def test_parse_origins_rejects_anything_but_plain_https_origins(bad: str) -> None:
    with pytest.raises(ValueError, match="CORS_ORIGINS"):
        parse_origins(bad)


def test_settings_refuse_a_wildcard_at_startup() -> None:
    with pytest.raises(ValueError, match="wildcards"):
        Settings(database_url="postgresql://x@h/db", cors_origins="*")


def _app(origins: tuple[str, ...]) -> FastAPI:
    app = FastAPI()
    install_cors(app, origins)

    @app.get("/ping")
    async def ping() -> dict[str, str]:
        return {"ok": "yes"}

    return app


async def _client(app: FastAPI) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://api")


async def test_allowed_origin_preflight_passes_without_credentials() -> None:
    async with await _client(_app((WEB,))) as client:
        response = await client.options(
            "/ping",
            headers={
                "Origin": WEB,
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "authorization",
            },
        )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == WEB
    assert "access-control-allow-credentials" not in response.headers


async def test_other_origin_gets_no_cors_headers() -> None:
    async with await _client(_app((WEB,))) as client:
        preflight = await client.options(
            "/ping",
            headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"},
        )
        simple = await client.get("/ping", headers={"Origin": "https://evil.example"})
    assert preflight.status_code == 400
    assert "access-control-allow-origin" not in simple.headers


async def test_unknown_request_header_is_refused_at_preflight() -> None:
    async with await _client(_app((WEB,))) as client:
        response = await client.options(
            "/ping",
            headers={
                "Origin": WEB,
                "Access-Control-Request-Method": "GET",
                "Access-Control-Request-Headers": "x-university-id",
            },
        )
    assert response.status_code == 400


async def test_no_origins_installs_nothing() -> None:
    async with await _client(_app(())) as client:
        response = await client.get("/ping", headers={"Origin": WEB})
    assert "access-control-allow-origin" not in response.headers


def test_create_app_reads_origins_from_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.settings import get_settings

    get_settings.cache_clear()
    monkeypatch.setenv("CORS_ORIGINS", WEB)
    app = create_app()
    # Building the app leaves the settings cache alone: tests and tools that change the
    # environment afterwards still get fresh settings.
    assert get_settings.cache_info().currsize == 0
    classes: list[object] = [m.cls for m in app.user_middleware]
    assert CORSMiddleware in classes
