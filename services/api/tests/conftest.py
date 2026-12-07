"""Test database: a real Postgres 16, never SQLite or mocks.

Set `TEST_DB_ADMIN_URL` to a superuser DSN (default: postgres@127.0.0.1:5432) and
`TEST_REDIS_URL` to a Redis database the suite may flush (default: db 15 on :6379). The suite
creates throwaway roles `nova_test_owner` / `nova_test_app` with random passwords and
recreates the databases `nova_test` and `nova_test_migrations` on every run.
"""

import asyncio
import os
import secrets
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import quote, urlsplit, urlunsplit

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine
from sqlalchemy.pool import NullPool

ADMIN_URL = os.environ.get("TEST_DB_ADMIN_URL", "postgresql://postgres@127.0.0.1:5432/postgres")
OWNER_ROLE, APP_ROLE = "nova_test_owner", "nova_test_app"
OWNER_PASSWORD, APP_PASSWORD = secrets.token_urlsafe(24), secrets.token_urlsafe(24)
API_DIR = Path(__file__).resolve().parent.parent
TEST_DATABASE = "nova_test"


def dsn(role: str, password: str, database: str) -> str:
    parts = urlsplit(ADMIN_URL)
    host = parts.hostname or "127.0.0.1"
    netloc = f"{quote(role)}:{quote(password)}@{host}:{parts.port or 5432}"
    return urlunsplit(("postgresql", netloc, f"/{database}", "", ""))


def async_dsn(role: str, password: str, database: str) -> str:
    return dsn(role, password, database).replace("postgresql://", "postgresql+asyncpg://", 1)


# Configure the app before any app module reads settings.
os.environ.update(
    DATABASE_URL=dsn(APP_ROLE, APP_PASSWORD, TEST_DATABASE),
    MIGRATION_DATABASE_URL=dsn(OWNER_ROLE, OWNER_PASSWORD, TEST_DATABASE),
)
os.environ["DB_APP_ROLE"] = APP_ROLE
os.environ["JWT_SIGNING_KEY"] = secrets.token_urlsafe(48)
# Redis for attempt limiting; a dedicated database index, flushed by the tests.
os.environ["REDIS_URL"] = os.environ.get("TEST_REDIS_URL", "redis://127.0.0.1:6379/15")

from app.db.bootstrap import BootstrapConfig, bootstrap  # noqa: E402


@dataclass(frozen=True)
class Db:
    name: str
    app_url: str
    owner_url: str


def create_database(name: str) -> Db:
    cfg = BootstrapConfig(
        admin_dsn=ADMIN_URL,
        db_name=name,
        owner_role=OWNER_ROLE,
        owner_password=OWNER_PASSWORD,
        app_role=APP_ROLE,
        app_password=APP_PASSWORD,
    )
    try:
        asyncio.run(bootstrap(cfg, recreate=True))
    except OSError as exc:  # pragma: no cover - environment problem, not a test result
        pytest.exit(f"Postgres is not reachable at TEST_DB_ADMIN_URL: {exc}", returncode=2)
    return Db(
        name=name,
        app_url=async_dsn(APP_ROLE, APP_PASSWORD, name),
        owner_url=async_dsn(OWNER_ROLE, OWNER_PASSWORD, name),
    )


def alembic_config(owner_url: str) -> Config:
    cfg = Config(str(API_DIR / "alembic.ini"))
    cfg.attributes["url"] = owner_url
    return cfg


@pytest.fixture(scope="session")
def database() -> Db:
    db = create_database(TEST_DATABASE)
    command.upgrade(alembic_config(db.owner_url), "head")
    return db


@pytest.fixture(scope="session")
def migrations_database() -> Db:
    """A separate database the migration tests may tear down and rebuild."""
    return create_database("nova_test_migrations")


@pytest.fixture(scope="session")
async def app_engine(database: Db) -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(database.app_url, poolclass=NullPool)
    yield engine
    await engine.dispose()


@pytest.fixture(scope="session")
async def owner_engine(database: Db) -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(database.owner_url, poolclass=NullPool)
    yield engine
    await engine.dispose()


@dataclass(frozen=True)
class Tenants:
    a: uuid.UUID
    b: uuid.UUID
    building_a: uuid.UUID
    building_b: uuid.UUID


async def insert_building(engine: AsyncEngine, university_id: uuid.UUID, name: str) -> uuid.UUID:
    """Insert through the normal path: app role, tenant set for the transaction."""
    async with engine.begin() as conn:
        await conn.execute(
            text("SELECT set_config('app.university_id', :u, true)"), {"u": str(university_id)}
        )
        row = await conn.execute(
            text("INSERT INTO buildings (name) VALUES (:n) RETURNING id"), {"n": name}
        )
        return uuid.UUID(str(row.scalar_one()))


@pytest.fixture
async def tenants(owner_engine: AsyncEngine, app_engine: AsyncEngine) -> Tenants:
    """Two fresh universities, one building each."""
    ids = []
    async with owner_engine.begin() as conn:
        for label in ("a", "b"):
            slug = f"test-{label}-{uuid.uuid4().hex[:8]}"
            row = await conn.execute(
                text("INSERT INTO universities (slug, name) VALUES (:s, :n) RETURNING id"),
                {"s": slug, "n": f"Test University {label.upper()}"},
            )
            ids.append(uuid.UUID(str(row.scalar_one())))
    a, b = ids
    return Tenants(
        a=a,
        b=b,
        building_a=await insert_building(app_engine, a, "Main A"),
        building_b=await insert_building(app_engine, b, "Main B"),
    )


async def _reset_app_singletons() -> None:
    from app.db.session import get_engine, get_sessionmaker
    from app.security.ratelimit import get_redis
    from app.settings import get_settings

    if get_engine.cache_info().currsize:
        await get_engine().dispose()
    if get_redis.cache_info().currsize:
        await get_redis().aclose()
    for cached in (get_settings, get_engine, get_sessionmaker, get_redis):
        cached.cache_clear()


@pytest.fixture
async def reset_app_singletons() -> AsyncIterator[None]:
    """Clear cached settings and engine so a test can point the app elsewhere."""
    await _reset_app_singletons()
    yield
    await _reset_app_singletons()
