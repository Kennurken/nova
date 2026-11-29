"""Public pilot request form (DEMO-B5) against real Postgres and Redis."""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.main import create_app
from app.security import ratelimit
from app.settings import get_settings

URL = "/public/pilot-requests"


def form(**overrides: Any) -> dict[str, Any]:
    marker = uuid.uuid4().hex[:8]  # finds this test's row among the others
    base: dict[str, Any] = {
        "university_name": f"  Тестовый университет {marker} ",
        "city": "Алматы",
        "website": "https://example.edu.kz",
        "contact_name": "Сериков Тимур",
        "contact_role": "it",
        "email": f" It-{marker}@Example.EDU.kz ",
        "phone": "",
        "comment": "Хотим пилот весной",
        "language": "ru",
        "consent": True,
        "consent_version": "2026-11-29",
    }
    return base | overrides


@pytest.fixture
async def app(database: object, reset_app_singletons: None) -> AsyncIterator[FastAPI]:
    await ratelimit.get_redis().flushdb()
    yield create_app()
    await ratelimit.get_redis().flushdb()


def client_from(app: FastAPI, ip: str) -> httpx.AsyncClient:
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False, client=(ip, 40000))
    return httpx.AsyncClient(transport=transport, base_url="http://test")


async def stored(owner_engine: AsyncEngine, email: str) -> list[dict[str, Any]]:
    async with owner_engine.begin() as conn:
        rows = await conn.execute(
            text("SELECT * FROM pilot_requests WHERE email = :e"), {"e": email}
        )
        return [dict(r._mapping) for r in rows]


async def test_a_request_is_stored_and_answered_blandly(
    app: FastAPI, owner_engine: AsyncEngine
) -> None:
    body = form()
    async with client_from(app, "198.51.100.1") as client:
        response = await client.post(URL, json=body)
    assert response.status_code == 202, response.text
    assert response.json() == {"status": "received"}  # no id, no "already there"

    email = body["email"].strip().lower()
    (row,) = await stored(owner_engine, email)
    assert row["university_name"] == body["university_name"].strip()
    assert row["status"] == "new"
    assert row["phone"] is None  # "" from the form is no phone
    assert row["consent_version"] == "2026-11-29"
    assert row["consent_at"] is not None


async def test_nothing_identifies_the_sender_beyond_the_form(owner_engine: AsyncEngine) -> None:
    async with owner_engine.begin() as conn:
        columns = set(
            (
                await conn.execute(
                    text(
                        "SELECT column_name FROM information_schema.columns"
                        " WHERE table_name = 'pilot_requests'"
                    )
                )
            ).scalars()
        )
    assert not {c for c in columns if "ip" in c.split("_") or "agent" in c or "token" in c}


async def test_the_app_role_may_insert_but_never_read(app_engine: AsyncEngine) -> None:
    for sql in (
        "SELECT count(*) FROM pilot_requests",
        "UPDATE pilot_requests SET status = 'approved'",
        "DELETE FROM pilot_requests",
    ):
        with pytest.raises(DBAPIError, match="permission denied"):
            async with app_engine.begin() as conn:
                await conn.execute(text(sql))


@pytest.mark.parametrize(
    "overrides",
    [
        {"consent": False},
        {"consent": None},
        {"email": "not-an-email"},
        {"phone": "call me"},
        {"contact_role": "boss"},
        {"language": "de"},
        {"university_name": "   "},
        {"comment": "x" * 2001},
        {"is_admin": True},  # unknown fields are refused, not ignored
    ],
)
async def test_bad_forms_are_refused(app: FastAPI, overrides: dict[str, Any]) -> None:
    async with client_from(app, "198.51.100.2") as client:
        response = await client.post(URL, json=form(**overrides))
    assert response.status_code == 422, (overrides, response.text)


async def test_the_limit_per_ip_counts_every_request(
    app: FastAPI, owner_engine: AsyncEngine
) -> None:
    limit = get_settings().leads_max_per_ip
    async with client_from(app, "203.0.113.9") as client:
        # Invalid requests use up the limit too: the form is no free probe.
        assert (await client.post(URL, json=form(consent=False))).status_code == 422
        for _ in range(limit - 1):
            assert (await client.post(URL, json=form())).status_code == 202
        blocked_body = form()
        blocked = await client.post(URL, json=blocked_body)
    assert blocked.status_code == 429
    assert blocked.json()["code"] == "rate_limited"
    retry_after = int(blocked.headers["retry-after"])
    assert 0 < retry_after <= get_settings().leads_window_seconds
    assert await stored(owner_engine, blocked_body["email"].strip().lower()) == []

    # Another address is not affected.
    async with client_from(app, "203.0.113.10") as other:
        assert (await other.post(URL, json=form())).status_code == 202
