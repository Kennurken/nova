import asyncio

from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import Connection, text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import NullPool

import app.db.models  # noqa: F401
from app.db.base import Base
from tests.conftest import Db, alembic_config


async def _tables(url: str) -> set[str]:
    engine = create_async_engine(url, poolclass=NullPool)
    try:
        async with engine.connect() as conn:
            rows = await conn.execute(
                text(
                    "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
                    " AND tablename <> 'alembic_version'"
                )
            )
            return {r[0] for r in rows}
    finally:
        await engine.dispose()


ALL_TABLES = {
    "universities",
    "buildings",
    "users",
    "user_sessions",
    "auth_events",
    "platform_admins",
    "platform_sessions",
    "platform_auth_events",
    "faculties",
    "departments",
    "faculty_staff",
    "study_groups",
    "group_members",
    "subjects",
    "rooms",
    "lessons",
    "structure_imports",
}


def _diff(connection: Connection) -> list[object]:
    ctx = MigrationContext.configure(connection, opts={"compare_server_default": True})
    return list(compare_metadata(ctx, Base.metadata))


async def _schema_diff(url: str) -> list[object]:
    engine = create_async_engine(url, poolclass=NullPool)
    try:
        async with engine.connect() as conn:
            return await conn.run_sync(_diff)
    finally:
        await engine.dispose()


def test_upgrade_downgrade_upgrade(migrations_database: Db) -> None:
    cfg = alembic_config(migrations_database.owner_url)
    url = migrations_database.owner_url

    command.upgrade(cfg, "head")
    assert asyncio.run(_tables(url)) == ALL_TABLES

    command.downgrade(cfg, "base")
    assert asyncio.run(_tables(url)) == set()

    command.upgrade(cfg, "head")
    assert asyncio.run(_tables(url)) == ALL_TABLES

    # The models and the migrations describe the same schema.
    assert asyncio.run(_schema_diff(url)) == []
