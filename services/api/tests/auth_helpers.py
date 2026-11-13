"""Helpers for the auth tests: accounts straight in the database, an API client."""

import secrets
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any

import httpx
import pyotp
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.security import passwords, totp


@dataclass
class Account:
    id: uuid.UUID
    university_slug: str | None
    login: str
    password: str
    totp_secret: str | None = None
    recovery_codes: list[str] | None = None

    def code(self) -> str:
        assert self.totp_secret is not None
        return pyotp.TOTP(self.totp_secret).now()


def new_password() -> str:
    return secrets.token_urlsafe(18)


async def university_slug(engine: AsyncEngine, university_id: uuid.UUID) -> str:
    async with engine.connect() as conn:
        row = await conn.execute(
            text("SELECT slug FROM universities WHERE id = :id"), {"id": university_id}
        )
        return str(row.scalar_one())


async def make_user(
    app_engine: AsyncEngine,
    owner_engine: AsyncEngine,
    university_id: uuid.UUID,
    role: str = "student",
    *,
    login: str | None = None,
    must_change: bool = False,
    with_totp: bool = False,
) -> Account:
    login = login or f"{role.replace('_', '')}-{uuid.uuid4().hex[:8]}"
    password = new_password()
    secret = totp.new_secret() if with_totp else None
    codes, hashes = totp.new_recovery_codes() if with_totp else ([], [])
    async with app_engine.begin() as conn:
        await conn.execute(
            text("SELECT set_config('app.university_id', :u, true)"), {"u": str(university_id)}
        )
        row = await conn.execute(
            text(
                "INSERT INTO users (login, role, password_hash, must_change_password,"
                " totp_secret, totp_enabled_at, recovery_code_hashes)"
                " VALUES (:l, :r, :h, :m, CAST(:s AS text),"
                " CASE WHEN CAST(:s AS text) IS NULL THEN NULL ELSE now() END, :c)"
                " RETURNING id"
            ),
            {
                "l": login,
                "r": role,
                "h": passwords.hash_password(password),
                "m": must_change,
                "s": secret,
                "c": hashes,
            },
        )
        user_id = uuid.UUID(str(row.scalar_one()))
    slug = await university_slug(owner_engine, university_id)
    return Account(user_id, slug, login, password, secret, codes or None)


async def make_platform_admin(app_engine: AsyncEngine, *, with_totp: bool = True) -> Account:
    login = f"root-{uuid.uuid4().hex[:8]}"
    password = new_password()
    secret = totp.new_secret() if with_totp else None
    async with app_engine.begin() as conn:
        row = await conn.execute(
            text(
                "INSERT INTO platform_admins (login, password_hash, must_change_password,"
                " totp_secret, totp_enabled_at)"
                " VALUES (:l, :h, false, CAST(:s AS text),"
                " CASE WHEN CAST(:s AS text) IS NULL THEN NULL ELSE now() END)"
                " RETURNING id"
            ),
            {"l": login, "h": passwords.hash_password(password), "s": secret},
        )
        admin_id = uuid.UUID(str(row.scalar_one()))
    return Account(admin_id, None, login, password, secret)


async def client_for(app: Any) -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client


async def login(
    client: httpx.AsyncClient, account: Account, password: str | None = None
) -> httpx.Response:
    if account.university_slug is None:
        return await client.post(
            "/auth/platform/login",
            json={"login": account.login, "password": password or account.password},
        )
    return await client.post(
        "/auth/login",
        json={
            "university": account.university_slug,
            "login": account.login,
            "password": password or account.password,
        },
    )


async def sign_in(client: httpx.AsyncClient, account: Account) -> dict[str, Any]:
    """Full sign-in, through TOTP when the account has it. Returns the token pair."""
    response = await login(client, account)
    assert response.status_code == 200, response.text
    body = response.json()
    if body["status"] == "totp_required":
        response = await client.post(
            "/auth/login/totp",
            json={"challenge_token": body["challenge_token"], "code": account.code()},
        )
        assert response.status_code == 200, response.text
        body = response.json()
    assert body["status"] == "ok", body
    tokens: dict[str, Any] = body["tokens"]
    return tokens


def bearer(tokens: dict[str, Any]) -> dict[str, str]:
    return {"Authorization": f"Bearer {tokens['access_token']}"}
