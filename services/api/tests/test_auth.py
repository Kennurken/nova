"""B1 + AS1 end to end against real Postgres 16 and Redis."""

import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pyotp
import pytest
from fastapi import FastAPI
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.auth.deps import TenantSession
from app.db.models import Building
from app.errors import ApiError
from app.main import create_app
from app.security import passwords, ratelimit
from tests.auth_helpers import (
    Account,
    bearer,
    client_for,
    login,
    make_platform_admin,
    make_user,
    new_password,
    sign_in,
)
from tests.conftest import Tenants

INVALID = {"message": "Invalid login or password", "code": "invalid_credentials"}


@pytest.fixture
async def app(database: object, reset_app_singletons: None) -> AsyncIterator[FastAPI]:
    await ratelimit.get_redis().flushdb()
    application = create_app()

    @application.get("/_test/buildings")
    async def buildings(session: TenantSession) -> list[str]:
        return list((await session.execute(select(Building.name))).scalars())

    yield application
    await ratelimit.get_redis().flushdb()


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[httpx.AsyncClient]:
    async for c in client_for(app):
        yield c


async def audit_events(
    engine: AsyncEngine, university_id: uuid.UUID, subject: uuid.UUID
) -> list[str]:
    async with engine.begin() as conn:
        await conn.execute(
            text("SELECT set_config('app.university_id', :u, true)"), {"u": str(university_id)}
        )
        rows = await conn.execute(
            text("SELECT event FROM auth_events WHERE subject_id = :s ORDER BY occurred_at"),
            {"s": subject},
        )
        return [r[0] for r in rows]


async def forget_totp_counter(
    engine: AsyncEngine, account: Account, university_id: uuid.UUID | None
) -> None:
    """Allow the current TOTP code again (tests sign in twice within 30 seconds)."""
    async with engine.begin() as conn:
        if university_id:
            await conn.execute(
                text("SELECT set_config('app.university_id', :u, true)"), {"u": str(university_id)}
            )
            await conn.execute(
                text("UPDATE users SET totp_last_counter = NULL WHERE id = :i"), {"i": account.id}
            )
        else:
            await conn.execute(
                text("UPDATE platform_admins SET totp_last_counter = NULL WHERE id = :i"),
                {"i": account.id},
            )


# --- sign-in --------------------------------------------------------------------------


async def test_student_signs_in(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    student = await make_user(app_engine, owner_engine, tenants.a)
    tokens = await sign_in(client, student)
    assert tokens["token_type"] == "bearer"
    assert tokens["expires_in"] == 600
    me = (await client.get("/auth/me", headers=bearer(tokens))).json()
    assert me["role"] == "student"
    assert me["kind"] == "user"
    assert me["university_id"] == str(tenants.a)
    assert me["university"]["id"] == str(tenants.a)
    assert me["university"]["name"] == "Test University A"
    assert me["full_name"] is None  # issued by hand, not imported
    assert (await client.get("/_test/buildings", headers=bearer(tokens))).json() == ["Main A"]
    assert "login_succeeded" in await audit_events(app_engine, tenants.a, student.id)


async def test_failures_look_identical(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    student = await make_user(app_engine, owner_engine, tenants.a)
    attempts = [
        {
            "university": student.university_slug,
            "login": student.login,
            "password": "wrong-password-1",
        },
        {
            "university": student.university_slug,
            "login": "nobody-here",
            "password": "wrong-password-1",
        },
        {"university": "no-such-university", "login": student.login, "password": student.password},
    ]
    for body in attempts:
        response = await client.post("/auth/login", json=body)
        assert response.status_code == 401
        assert response.json() == INVALID
    assert "login_failed" in await audit_events(app_engine, tenants.a, student.id)


async def test_unknown_accounts_cost_the_same_password_work(
    client: httpx.AsyncClient,
    app_engine: AsyncEngine,
    owner_engine: AsyncEngine,
    tenants: Tenants,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[str | None] = []
    real = passwords.verify_password

    def spy(password_hash: str | None, password: str) -> bool:
        calls.append(password_hash)
        return real(password_hash, password)

    monkeypatch.setattr(passwords, "verify_password", spy)
    student = await make_user(app_engine, owner_engine, tenants.a)
    for university, login_name in (
        (student.university_slug, "nobody-here"),
        ("no-such-university", "nobody-here"),
        (student.university_slug, student.login),
    ):
        await client.post(
            "/auth/login",
            json={"university": university, "login": login_name, "password": "x" * 12},
        )
    # One Argon2 verification per attempt; unknown accounts verify the dummy hash.
    assert len(calls) == 3
    assert calls[0] is None
    assert calls[1] is None
    assert calls[2] is not None


async def test_password_of_another_university_does_not_work(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    in_a = await make_user(app_engine, owner_engine, tenants.a, login="same-login")
    in_b = await make_user(app_engine, owner_engine, tenants.b, login="same-login")
    response = await client.post(
        "/auth/login",
        json={"university": in_a.university_slug, "login": "same-login", "password": in_b.password},
    )
    assert response.json() == INVALID
    tokens_b = await sign_in(client, in_b)
    assert (await client.get("/_test/buildings", headers=bearer(tokens_b))).json() == ["Main B"]


async def test_login_is_case_insensitive(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    student = await make_user(app_engine, owner_engine, tenants.a)
    response = await client.post(
        "/auth/login",
        json={
            "university": student.university_slug.upper() if student.university_slug else "",
            "login": f"  {student.login.upper()} ",
            "password": student.password,
        },
    )
    assert response.json()["status"] == "ok"


async def test_inactive_account_cannot_sign_in(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    student = await make_user(app_engine, owner_engine, tenants.a)
    tokens = await sign_in(client, student)
    async with app_engine.begin() as conn:
        await conn.execute(
            text("SELECT set_config('app.university_id', :u, true)"), {"u": str(tenants.a)}
        )
        await conn.execute(
            text("UPDATE users SET is_active = false WHERE id = :i"), {"i": student.id}
        )
    assert (await login(client, student)).json() == INVALID
    assert (await client.get("/auth/me", headers=bearer(tokens))).status_code == 401
    refreshed = await client.post("/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert refreshed.status_code == 401


# --- attempt limiting ------------------------------------------------------------------


async def test_account_is_limited_even_with_the_right_password(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    student = await make_user(app_engine, owner_engine, tenants.a)
    for _ in range(10):
        assert (await login(client, student, "wrong-password-1")).status_code == 401
    response = await login(client, student)
    assert response.status_code == 429
    assert response.json()["code"] == "too_many_attempts"


async def test_unknown_login_is_limited_the_same_way(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    ghost = Account(
        uuid.uuid4(),
        (await make_user(app_engine, owner_engine, tenants.a)).university_slug,
        "ghost",
        "x" * 12,
    )
    statuses = [(await login(client, ghost)).status_code for _ in range(11)]
    assert statuses == [401] * 10 + [429]


async def test_ip_is_limited_across_logins(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    slug = (await make_user(app_engine, owner_engine, tenants.a)).university_slug
    for i in range(50):
        response = await client.post(
            "/auth/login", json={"university": slug, "login": f"guess-{i}", "password": "x" * 12}
        )
        assert response.status_code == 401
    response = await client.post(
        "/auth/login", json={"university": slug, "login": "guess-new", "password": "x" * 12}
    )
    assert response.status_code == 429


async def test_success_clears_the_account_counter(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    student = await make_user(app_engine, owner_engine, tenants.a)
    for _ in range(9):
        await login(client, student, "wrong-password-1")
    await sign_in(client, student)
    for _ in range(9):
        await login(client, student, "wrong-password-1")
    assert (await login(client, student)).status_code == 200


async def test_successful_sign_ins_do_not_use_up_the_ip_limit(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    # A class behind one NAT signs in many times within a window: every attempt is
    # reserved on the IP counter up front, and each success gives its attempt back.
    student = await make_user(app_engine, owner_engine, tenants.a)
    for _ in range(55):
        assert (await login(client, student)).status_code == 200
    for i in range(50):
        response = await client.post(
            "/auth/login",
            json={"university": student.university_slug, "login": f"g-{i}", "password": "x" * 12},
        )
        assert response.status_code == 401
    assert (await login(client, student)).status_code == 429


async def test_attempt_refused_for_the_ip_does_not_count_against_the_account(
    client: httpx.AsyncClient,
) -> None:
    account = ratelimit.account_key("u:x", "victim")
    ip = ratelimit.ip_key("198.51.100.10")
    await ratelimit.get_redis().set(ip, 50, ex=60)
    with pytest.raises(ApiError) as caught:
        await ratelimit.ensure_allowed((account, 10), (ip, 50))
    assert caught.value.status_code == 429
    assert await ratelimit.get_redis().exists(account) == 0
    assert await ratelimit.get_redis().get(ip) == b"50"


async def test_refund_never_resurrects_an_expired_counter(client: httpx.AsyncClient) -> None:
    key = ratelimit.ip_key("198.51.100.9")
    await ratelimit.succeeded(refund=(key,))  # nothing to give back: the key stays absent
    assert await ratelimit.get_redis().exists(key) == 0
    await ratelimit.ensure_allowed((key, 50))
    await ratelimit.succeeded(refund=(key,))
    assert await ratelimit.get_redis().get(key) == b"0"
    assert await ratelimit.get_redis().ttl(key) > 0


async def test_sign_in_fails_closed_without_redis(
    app: FastAPI,
    app_engine: AsyncEngine,
    owner_engine: AsyncEngine,
    tenants: Tenants,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    student = await make_user(app_engine, owner_engine, tenants.a)
    await ratelimit.get_redis().aclose()
    ratelimit.get_redis.cache_clear()
    from app.settings import get_settings

    monkeypatch.setenv("REDIS_URL", "redis://127.0.0.1:1/0")
    get_settings.cache_clear()
    async for c in client_for(app):
        response = await login(c, student)
    assert response.status_code == 503
    assert response.json()["code"] == "auth_unavailable"
    await ratelimit.get_redis().aclose()
    ratelimit.get_redis.cache_clear()
    monkeypatch.undo()
    get_settings.cache_clear()


# --- temporary password and TOTP -------------------------------------------------------


async def test_temporary_password_must_be_changed(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    student = await make_user(app_engine, owner_engine, tenants.a, must_change=True)
    body = (await login(client, student)).json()
    assert body["status"] == "password_change_required"
    assert body["tokens"] is None
    challenge = body["challenge_token"]
    # A challenge token is not an access token.
    assert (
        await client.get("/auth/me", headers={"Authorization": f"Bearer {challenge}"})
    ).status_code == 401

    short = await client.post(
        "/auth/password/initial", json={"challenge_token": challenge, "new_password": "short"}
    )
    assert short.json()["code"] == "password_too_short"
    reused = await client.post(
        "/auth/password/initial",
        json={"challenge_token": challenge, "new_password": student.password},
    )
    assert reused.json()["code"] == "password_reused"

    fresh = new_password()
    done = await client.post(
        "/auth/password/initial", json={"challenge_token": challenge, "new_password": fresh}
    )
    assert done.json()["status"] == "ok"
    # The challenge dies with the old password.
    again = await client.post(
        "/auth/password/initial",
        json={"challenge_token": challenge, "new_password": new_password()},
    )
    assert again.json()["code"] == "invalid_token"
    assert (await login(client, student)).json() == INVALID
    assert (await login(client, student, fresh)).json()["status"] == "ok"
    assert "password_changed" in await audit_events(app_engine, tenants.a, student.id)


async def _enroll(client: httpx.AsyncClient, challenge: str) -> tuple[str, str, dict[str, Any]]:
    """Enrol TOTP; returns (secret, the code that confirmed it, response body)."""
    enrollment = (
        await client.post("/auth/totp/enroll", json={"challenge_token": challenge})
    ).json()
    assert enrollment["otpauth_uri"].startswith("otpauth://totp/Nova:")
    secret = enrollment["secret"]
    wrong = await client.post(
        "/auth/totp/enroll/confirm", json={"challenge_token": challenge, "code": "000000"}
    )
    if wrong.status_code == 200:  # astronomically unlikely: 000000 was the real code
        return secret, "000000", wrong.json()
    assert wrong.json()["code"] == "invalid_totp_code"
    code = pyotp.TOTP(secret).now()
    confirmed = await client.post(
        "/auth/totp/enroll/confirm", json={"challenge_token": challenge, "code": code}
    )
    assert confirmed.status_code == 200, confirmed.text
    return secret, code, confirmed.json()


async def test_teacher_must_enrol_totp_and_then_use_it(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    teacher = await make_user(app_engine, owner_engine, tenants.a, "teacher", must_change=True)
    body = (await login(client, teacher)).json()
    fresh = new_password()
    body = (
        await client.post(
            "/auth/password/initial",
            json={"challenge_token": body["challenge_token"], "new_password": fresh},
        )
    ).json()
    assert body["status"] == "totp_enrollment_required"
    teacher.password = fresh
    teacher.totp_secret, enrol_code, done = await _enroll(client, body["challenge_token"])
    assert done["status"] == "ok"
    assert len(done["recovery_codes"]) == 10

    # Next sign-in asks for the code; the code already used at enrolment is refused.
    # Replay that exact code: a freshly generated one may belong to the next 30 s step
    # and be accepted legitimately.
    body = (await login(client, teacher)).json()
    assert body["status"] == "totp_required"
    replay = await client.post(
        "/auth/login/totp",
        json={"challenge_token": body["challenge_token"], "code": enrol_code},
    )
    assert replay.json()["code"] == "invalid_totp_code"
    # A recovery code works once.
    code = done["recovery_codes"][0]
    ok = await client.post(
        "/auth/login/totp", json={"challenge_token": body["challenge_token"], "recovery_code": code}
    )
    assert ok.json()["status"] == "ok"
    body = (await login(client, teacher)).json()
    used = await client.post(
        "/auth/login/totp", json={"challenge_token": body["challenge_token"], "recovery_code": code}
    )
    assert used.json()["code"] == "invalid_totp_code"
    events = await audit_events(app_engine, tenants.a, teacher.id)
    assert {"totp_enabled", "recovery_code_used", "totp_failed"} <= set(events)


async def test_totp_attempts_are_limited(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    teacher = await make_user(app_engine, owner_engine, tenants.a, "teacher", with_totp=True)
    challenge = (await login(client, teacher)).json()["challenge_token"]
    wrong = "111111" if teacher.code() != "111111" else "222222"
    for _ in range(5):
        response = await client.post(
            "/auth/login/totp", json={"challenge_token": challenge, "code": wrong}
        )
        assert response.status_code == 401
    response = await client.post(
        "/auth/login/totp", json={"challenge_token": challenge, "code": teacher.code()}
    )
    assert response.status_code == 429


async def test_student_is_not_forced_into_totp(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    for role in ("student", "group_leader"):
        account = await make_user(app_engine, owner_engine, tenants.a, role)
        assert (await login(client, account)).json()["status"] == "ok"
    for role in ("teacher", "curator", "dean_office", "rectorate", "university_admin"):
        account = await make_user(app_engine, owner_engine, tenants.a, role)
        assert (await login(client, account)).json()["status"] == "totp_enrollment_required"


async def test_regenerate_recovery_codes(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    teacher = await make_user(app_engine, owner_engine, tenants.a, "teacher", with_totp=True)
    tokens = await sign_in(client, teacher)
    await forget_totp_counter(app_engine, teacher, tenants.a)
    response = await client.post(
        "/auth/totp/recovery-codes", json={"code": teacher.code()}, headers=bearer(tokens)
    )
    assert response.status_code == 200
    new_codes = response.json()["recovery_codes"]
    assert len(new_codes) == 10
    assert teacher.recovery_codes is not None
    assert not set(new_codes) & set(teacher.recovery_codes)


# --- refresh and device sessions --------------------------------------------------------


async def test_refresh_rotates_and_detects_reuse(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    student = await make_user(app_engine, owner_engine, tenants.a)
    first = await sign_in(client, student)
    second = (
        await client.post("/auth/refresh", json={"refresh_token": first["refresh_token"]})
    ).json()
    assert second["refresh_token"] != first["refresh_token"]
    assert (await client.get("/auth/me", headers=bearer(second))).status_code == 200

    stolen = await client.post("/auth/refresh", json={"refresh_token": first["refresh_token"]})
    assert stolen.json()["code"] == "invalid_token"
    # Reuse revoked the whole session: the legitimate pair is dead too.
    assert (
        await client.post("/auth/refresh", json={"refresh_token": second["refresh_token"]})
    ).status_code == 401
    assert (await client.get("/auth/me", headers=bearer(second))).json()[
        "code"
    ] == "session_expired"
    assert "refresh_reuse_detected" in await audit_events(app_engine, tenants.a, student.id)


async def test_refresh_token_cannot_cross_universities(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    student = await make_user(app_engine, owner_engine, tenants.a)
    tokens = await sign_in(client, student)
    _, session_id, secret = tokens["refresh_token"].split(".")
    forged = f"{tenants.b}.{session_id}.{secret}"
    assert (await client.post("/auth/refresh", json={"refresh_token": forged})).status_code == 401
    garbage = await client.post("/auth/refresh", json={"refresh_token": "not-a-token"})
    assert garbage.json()["code"] == "invalid_token"


async def test_sessions_list_revoke_and_logout(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    student = await make_user(app_engine, owner_engine, tenants.a)
    phone = await sign_in(client, student)
    laptop = await sign_in(client, student)
    sessions = (await client.get("/auth/sessions", headers=bearer(laptop))).json()
    assert len(sessions) == 2
    current = [s for s in sessions if s["current"]]
    other = [s for s in sessions if not s["current"]]
    assert len(current) == len(other) == 1

    revoked = await client.delete(f"/auth/sessions/{other[0]['id']}", headers=bearer(laptop))
    assert revoked.status_code == 204
    assert (await client.get("/auth/me", headers=bearer(phone))).status_code == 401
    assert (
        await client.delete(f"/auth/sessions/{uuid.uuid4()}", headers=bearer(laptop))
    ).status_code == 404

    # Another person's session id is "not found" for me.
    someone = await make_user(app_engine, owner_engine, tenants.a)
    theirs = await sign_in(client, someone)
    their_id = (await client.get("/auth/sessions", headers=bearer(theirs))).json()[0]["id"]
    assert (
        await client.delete(f"/auth/sessions/{their_id}", headers=bearer(laptop))
    ).status_code == 404
    assert (await client.get("/auth/me", headers=bearer(theirs))).status_code == 200

    assert (await client.post("/auth/logout", headers=bearer(laptop))).status_code == 204
    assert (await client.get("/auth/me", headers=bearer(laptop))).status_code == 401
    assert (
        await client.post("/auth/refresh", json={"refresh_token": laptop["refresh_token"]})
    ).status_code == 401
    assert "session_revoked" in await audit_events(app_engine, tenants.a, student.id)


async def test_change_password_signs_out_other_devices(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    student = await make_user(app_engine, owner_engine, tenants.a)
    other = await sign_in(client, student)
    current = await sign_in(client, student)
    wrong = await client.post(
        "/auth/password",
        json={"current_password": "wrong-password-1", "new_password": new_password()},
        headers=bearer(current),
    )
    assert wrong.json() == INVALID
    fresh = new_password()
    ok = await client.post(
        "/auth/password",
        json={"current_password": student.password, "new_password": fresh},
        headers=bearer(current),
    )
    assert ok.status_code == 204
    assert (await client.get("/auth/me", headers=bearer(current))).status_code == 200
    assert (await client.get("/auth/me", headers=bearer(other))).status_code == 401
    assert (await login(client, student, fresh)).json()["status"] == "ok"


async def test_bad_and_missing_tokens(client: httpx.AsyncClient) -> None:
    assert (await client.get("/auth/me")).json()["code"] == "unauthenticated"
    response = await client.get("/auth/me", headers={"Authorization": "Bearer nonsense"})
    assert response.json()["code"] == "invalid_token"


# --- university admin -------------------------------------------------------------------


async def test_admin_issues_account_and_user_completes_first_sign_in(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    admin = await make_user(app_engine, owner_engine, tenants.a, "university_admin", with_totp=True)
    tokens = await sign_in(client, admin)
    login_name = f"New.Student-{uuid.uuid4().hex[:6]}"
    created = await client.post(
        "/admin/users", json={"login": login_name, "role": "student"}, headers=bearer(tokens)
    )
    assert created.status_code == 201, created.text
    issued = created.json()
    assert issued["user"]["login"] == login_name.lower()
    assert issued["user"]["must_change_password"] is True
    duplicate = await client.post(
        "/admin/users", json={"login": login_name, "role": "student"}, headers=bearer(tokens)
    )
    assert duplicate.json()["code"] == "login_taken"

    new_user = Account(
        uuid.UUID(issued["user"]["id"]),
        admin.university_slug,
        login_name,
        issued["temporary_password"],
    )
    assert (await login(client, new_user)).json()["status"] == "password_change_required"
    assert "account_created" in await audit_events(app_engine, tenants.a, new_user.id)


async def test_admin_rules(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    admin = await make_user(app_engine, owner_engine, tenants.a, "university_admin", with_totp=True)
    tokens = await sign_in(client, admin)
    h = bearer(tokens)
    made_admin = await client.post(
        "/admin/users", json={"login": "boss-two", "role": "university_admin"}, headers=h
    )
    assert made_admin.json()["code"] == "role_not_assignable"
    bad_login = await client.post(
        "/admin/users", json={"login": "has space", "role": "student"}, headers=h
    )
    assert bad_login.json()["code"] == "invalid_login"
    bad_role = await client.post(
        "/admin/users", json={"login": "someone", "role": "platform_admin"}, headers=h
    )
    assert bad_role.json()["code"] == "validation_error"
    self_reset = await client.post(f"/admin/users/{admin.id}/reset-password", headers=h)
    assert self_reset.json()["code"] == "cannot_target_self"

    student = await make_user(app_engine, owner_engine, tenants.a)
    student_tokens = await sign_in(client, student)
    assert (await client.get("/admin/users", headers=bearer(student_tokens))).json()[
        "code"
    ] == "forbidden"

    promote = await client.patch(
        f"/admin/users/{student.id}/role", json={"role": "university_admin"}, headers=h
    )
    assert promote.json()["code"] == "role_not_assignable"


async def test_admin_reset_password_and_role_change_revoke_sessions(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    admin = await make_user(app_engine, owner_engine, tenants.a, "university_admin", with_totp=True)
    h = bearer(await sign_in(client, admin))
    student = await make_user(app_engine, owner_engine, tenants.a)
    student_tokens = await sign_in(client, student)

    reset = await client.post(f"/admin/users/{student.id}/reset-password", headers=h)
    assert reset.status_code == 200
    assert (await client.get("/auth/me", headers=bearer(student_tokens))).status_code == 401
    assert (await login(client, student)).json() == INVALID
    student.password = reset.json()["temporary_password"]
    assert (await login(client, student)).json()["status"] == "password_change_required"

    other = await make_user(app_engine, owner_engine, tenants.a)
    other_tokens = await sign_in(client, other)
    changed = await client.patch(
        f"/admin/users/{other.id}/role", json={"role": "teacher"}, headers=h
    )
    assert changed.json()["role"] == "teacher"
    assert (await client.get("/auth/me", headers=bearer(other_tokens))).status_code == 401
    # A teacher now has to enrol TOTP.
    assert (await login(client, other)).json()["status"] == "totp_enrollment_required"
    events = await audit_events(app_engine, tenants.a, other.id)
    assert "role_changed" in events


async def test_admin_reset_totp(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    admin = await make_user(app_engine, owner_engine, tenants.a, "university_admin", with_totp=True)
    h = bearer(await sign_in(client, admin))
    teacher = await make_user(app_engine, owner_engine, tenants.a, "teacher", with_totp=True)
    response = await client.post(f"/admin/users/{teacher.id}/reset-totp", headers=h)
    assert response.json()["totp_enabled"] is False
    assert (await login(client, teacher)).json()["status"] == "totp_enrollment_required"


async def test_forced_password_change_still_asks_for_totp(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    # An admin reset leaves TOTP on: the temporary password alone must not open a session.
    teacher = await make_user(
        app_engine, owner_engine, tenants.a, "teacher", must_change=True, with_totp=True
    )
    body = (await login(client, teacher)).json()
    assert body["status"] == "password_change_required"
    body = (
        await client.post(
            "/auth/password/initial",
            json={"challenge_token": body["challenge_token"], "new_password": new_password()},
        )
    ).json()
    assert body["status"] == "totp_required"
    assert "tokens" not in body or body["tokens"] is None
    done = await client.post(
        "/auth/login/totp",
        json={"challenge_token": body["challenge_token"], "code": teacher.code()},
    )
    assert done.json()["status"] == "ok"


async def test_admin_cannot_take_over_another_admin(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    admin = await make_user(app_engine, owner_engine, tenants.a, "university_admin", with_totp=True)
    peer = await make_user(app_engine, owner_engine, tenants.a, "university_admin", with_totp=True)
    h = bearer(await sign_in(client, admin))
    for call in (
        client.post(f"/admin/users/{peer.id}/reset-password", headers=h),
        client.post(f"/admin/users/{peer.id}/reset-totp", headers=h),
        client.patch(f"/admin/users/{peer.id}/role", json={"role": "teacher"}, headers=h),
    ):
        assert (await call).json()["code"] == "role_not_assignable"
    # The peer signs in as before: password and second factor untouched.
    assert (await sign_in(client, peer))["access_token"]


async def test_admin_sees_and_touches_only_own_university(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    admin_a = await make_user(
        app_engine, owner_engine, tenants.a, "university_admin", with_totp=True
    )
    student_b = await make_user(app_engine, owner_engine, tenants.b)
    h = bearer(await sign_in(client, admin_a))
    listed = {u["id"] for u in (await client.get("/admin/users", headers=h)).json()}
    assert str(student_b.id) not in listed
    assert str(admin_a.id) in listed
    for call in (
        client.post(f"/admin/users/{student_b.id}/reset-password", headers=h),
        client.patch(f"/admin/users/{student_b.id}/role", json={"role": "teacher"}, headers=h),
        client.post(f"/admin/users/{student_b.id}/reset-totp", headers=h),
    ):
        assert (await call).status_code == 404
    assert (await login(client, student_b)).json()["status"] == "ok"


# --- platform admin -----------------------------------------------------------------------


async def test_platform_admin_has_no_path_to_tenant_data(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    root = await make_platform_admin(app_engine)
    tokens = await sign_in(client, root)
    me = (await client.get("/auth/me", headers=bearer(tokens))).json()
    assert me["role"] == "platform_admin"
    assert me["university_id"] is None
    h = bearer(tokens)
    assert (await client.get("/_test/buildings", headers=h)).json()["code"] == "forbidden"
    assert (await client.get("/admin/users", headers=h)).json()["code"] == "forbidden"
    # The registry is visible, it holds no personal data.
    slugs = {u["slug"] for u in (await client.get("/platform/universities", headers=h)).json()}
    assert len(slugs) >= 2


async def test_university_people_cannot_use_platform_endpoints(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    admin = await make_user(app_engine, owner_engine, tenants.a, "university_admin", with_totp=True)
    h = bearer(await sign_in(client, admin))
    assert (await client.get("/platform/universities", headers=h)).json()["code"] == "forbidden"
    assert (
        await client.post("/platform/universities", json={"slug": "x", "name": "X"}, headers=h)
    ).status_code == 403


async def test_platform_tokens_cannot_be_turned_into_tenant_tokens(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    root = await make_platform_admin(app_engine)
    tokens = await sign_in(client, root)
    _, session_id, secret = tokens["refresh_token"].split(".")
    forged = f"{tenants.a}.{session_id}.{secret}"
    assert (await client.post("/auth/refresh", json={"refresh_token": forged})).status_code == 401
    # The same login inside a university is a different, unrelated account.
    same = await client.post(
        "/auth/login",
        json={
            "university": (await make_user(app_engine, owner_engine, tenants.a)).university_slug,
            "login": root.login,
            "password": root.password,
        },
    )
    assert same.json() == INVALID


async def test_platform_creates_university_and_appoints_admin(
    client: httpx.AsyncClient, app_engine: AsyncEngine, owner_engine: AsyncEngine
) -> None:
    root = await make_platform_admin(app_engine)
    h = bearer(await sign_in(client, root))
    slug = f"uni-{uuid.uuid4().hex[:8]}"
    created = await client.post(
        "/platform/universities", json={"slug": slug, "name": "New University"}, headers=h
    )
    assert created.status_code == 201, created.text
    university_id = created.json()["id"]
    again = await client.post(
        "/platform/universities", json={"slug": slug, "name": "Dup"}, headers=h
    )
    assert again.json()["code"] == "slug_taken"

    appointed = await client.post(
        f"/platform/universities/{university_id}/admins", json={"login": "rector"}, headers=h
    )
    assert appointed.status_code == 201, appointed.text
    body = appointed.json()
    assert set(body) == {"user_id", "temporary_password"}  # write-only: no tenant data back
    missing = await client.post(
        f"/platform/universities/{uuid.uuid4()}/admins", json={"login": "rector"}, headers=h
    )
    assert missing.json()["code"] == "not_found"

    new_admin = Account(uuid.UUID(body["user_id"]), slug, "rector", body["temporary_password"])
    assert (await login(client, new_admin)).json()["status"] == "password_change_required"
    events = await audit_events(app_engine, uuid.UUID(university_id), new_admin.id)
    assert events[0] == "account_created"


async def test_platform_admin_first_sign_in(
    client: httpx.AsyncClient, app_engine: AsyncEngine
) -> None:
    from app.cli import create_platform_admin

    login_name = f"ops-{uuid.uuid4().hex[:6]}"
    temporary = await create_platform_admin(login_name)
    account = Account(uuid.uuid4(), None, login_name, temporary)
    body = (await login(client, account)).json()
    assert body["status"] == "password_change_required"
    body = (
        await client.post(
            "/auth/password/initial",
            json={"challenge_token": body["challenge_token"], "new_password": new_password()},
        )
    ).json()
    assert body["status"] == "totp_enrollment_required"
    _, _, done = await _enroll(client, body["challenge_token"])
    assert done["status"] == "ok"
    me = (await client.get("/auth/me", headers=bearer(done["tokens"]))).json()
    assert me["kind"] == "platform"
    assert me["university"] is None
    assert me["full_name"] is None
