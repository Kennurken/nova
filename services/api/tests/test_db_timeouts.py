"""Timeouts on the application role (OPT-007).

The suite's own app role gets the production values from `bootstrap`, so every other
test runs under them too. The limits themselves are checked on a second role with short
values, so no test waits 15 seconds.
"""

import asyncio
import secrets
import time
from collections.abc import AsyncIterator

import asyncpg  # type: ignore[import-untyped]
import httpx
import pytest
from fastapi import FastAPI
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.db.bootstrap import BootstrapConfig, bootstrap
from app.db.session import allow_long_transaction
from app.errors import install_error_handlers
from app.settings import Settings
from tests.auth_helpers import client_for
from tests.conftest import ADMIN_URL, OWNER_PASSWORD, OWNER_ROLE, Db, dsn

SHORT_ROLE = "nova_test_short"
SHORT_PASSWORD = secrets.token_urlsafe(24)


async def show(conn: AsyncSession | asyncpg.Connection, name: str) -> str:
    if isinstance(conn, AsyncSession):
        return str((await conn.execute(text(f"SHOW {name}"))).scalar_one())
    return str(await conn.fetchval(f"SHOW {name}"))


# --- settings and errors, no database ----------------------------------------------------


def test_timeouts_default_to_the_planned_values() -> None:
    settings = Settings(database_url="postgresql://nova_app@db/nova")
    assert (
        settings.db_statement_timeout,
        settings.db_lock_timeout,
        settings.db_idle_in_transaction_timeout,
        settings.db_bulk_timeout,
    ) == ("15s", "5s", "10s", "120s")


@pytest.mark.parametrize("value", ["", "15 s", "15sec", "-1s", "1s'; DROP ROLE nova_app; --"])
def test_a_timeout_must_be_a_plain_duration(value: str) -> None:
    with pytest.raises(ValidationError):
        Settings(database_url="postgresql://nova_app@db/nova", db_statement_timeout=value)


class _PgError(Exception):
    def __init__(self, sqlstate: str) -> None:
        super().__init__(sqlstate)
        self.sqlstate = sqlstate


@pytest.fixture
async def failing_client() -> AsyncIterator[httpx.AsyncClient]:
    app = FastAPI()
    install_error_handlers(app)

    @app.get("/fail/{sqlstate}")
    async def fail(sqlstate: str) -> None:
        raise DBAPIError("SELECT 1", None, _PgError(sqlstate))

    async for client in client_for(app):
        yield client


@pytest.mark.parametrize("sqlstate", ["57014", "55P03", "25P03"])
async def test_a_database_timeout_answers_503(
    failing_client: httpx.AsyncClient, sqlstate: str
) -> None:
    response = await failing_client.get(f"/fail/{sqlstate}")
    assert response.status_code == 503
    assert response.json()["code"] == "database_timeout"
    assert response.headers["retry-after"] == "5"


async def test_other_database_errors_stay_500(failing_client: httpx.AsyncClient) -> None:
    response = await failing_client.get("/fail/23505")
    assert response.status_code == 500
    assert response.json()["code"] == "internal_error"


# --- the real roles ----------------------------------------------------------------------


async def test_the_app_role_starts_every_session_with_the_limits(app_engine: AsyncEngine) -> None:
    async with app_engine.connect() as conn:
        values = [
            (await conn.execute(text(f"SHOW {name}"))).scalar_one()
            for name in ("statement_timeout", "lock_timeout", "idle_in_transaction_session_timeout")
        ]
    assert values == ["15s", "5s", "10s"]


async def test_the_owner_role_has_no_limits(owner_engine: AsyncEngine) -> None:
    async with owner_engine.connect() as conn:
        assert (await conn.execute(text("SHOW statement_timeout"))).scalar_one() == "0"


async def test_a_long_transaction_raises_the_limits_for_itself_only(
    app_engine: AsyncEngine,
) -> None:
    async with app_engine.connect() as conn, AsyncSession(bind=conn) as session:
        async with session.begin():
            await allow_long_transaction(session)
            raised = [
                await show(session, name)
                for name in (
                    "statement_timeout",
                    "lock_timeout",
                    "idle_in_transaction_session_timeout",
                )
            ]
        async with session.begin():  # the same connection, the next transaction
            after = await show(session, "statement_timeout")
    assert raised == ["2min", "2min", "2min"]
    assert after == "15s"


@pytest.fixture
async def short_role(database: Db) -> str:
    """A second app role with short limits, set by the real bootstrap, run twice."""
    cfg = BootstrapConfig(
        admin_dsn=ADMIN_URL,
        db_name=database.name,
        owner_role=OWNER_ROLE,
        owner_password=OWNER_PASSWORD,
        app_role=SHORT_ROLE,
        app_password=SHORT_PASSWORD,
        statement_timeout="1s",
        lock_timeout="300ms",
        idle_in_transaction_session_timeout="2s",
    )
    await bootstrap(cfg)
    await bootstrap(cfg)  # idempotent: a second run (every deploy) changes nothing
    return dsn(SHORT_ROLE, SHORT_PASSWORD, database.name)


@pytest.fixture
async def short_conn(short_role: str) -> AsyncIterator[asyncpg.Connection]:
    conn = await asyncpg.connect(short_role)
    try:
        yield conn
    finally:
        if not conn.is_closed():
            await conn.close()


async def test_bootstrap_sets_the_role_limits(short_conn: asyncpg.Connection) -> None:
    assert await show(short_conn, "statement_timeout") == "1s"
    assert await show(short_conn, "lock_timeout") == "300ms"
    assert await show(short_conn, "idle_in_transaction_session_timeout") == "2s"


async def test_a_long_query_is_cancelled_at_the_statement_timeout(
    short_conn: asyncpg.Connection,
) -> None:
    started = time.monotonic()
    with pytest.raises(asyncpg.exceptions.QueryCanceledError):
        await short_conn.execute("SELECT pg_sleep(20)")
    assert time.monotonic() - started < 5
    assert await short_conn.fetchval("SELECT 1") == 1  # the connection survives


async def test_a_lock_wait_gives_up_at_the_lock_timeout(
    short_role: str, short_conn: asyncpg.Connection
) -> None:
    holder = await asyncpg.connect(short_role)
    try:
        async with holder.transaction():
            await holder.execute("SELECT pg_advisory_xact_lock(7007)")
            started = time.monotonic()
            with pytest.raises(asyncpg.exceptions.LockNotAvailableError):
                await short_conn.execute("SELECT pg_advisory_lock(7007)")
            assert time.monotonic() - started < 1.5
    finally:
        await holder.close()


async def test_a_forgotten_open_transaction_is_closed(
    short_conn: asyncpg.Connection,
) -> None:
    await short_conn.execute("BEGIN")
    pid = await short_conn.fetchval("SELECT pg_backend_pid()")
    await asyncio.sleep(3)  # longer than the role's 2 s idle-in-transaction limit
    admin = await asyncpg.connect(ADMIN_URL)
    try:
        alive = await admin.fetchval("SELECT count(*) FROM pg_stat_activity WHERE pid = $1", pid)
    finally:
        await admin.close()
    assert alive == 0
    with pytest.raises(
        (
            asyncpg.exceptions.IdleInTransactionSessionTimeoutError,
            asyncpg.exceptions.ConnectionDoesNotExistError,
            asyncpg.exceptions.InterfaceError,
        )
    ):
        await short_conn.execute("SELECT 1")
