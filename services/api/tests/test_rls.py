"""Tenant isolation, checked as the real application role against real Postgres."""

import uuid

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine, AsyncSession, create_async_engine

from app.db.guard import role_problems
from app.db.models import Building, University
from app.db.session import bind_tenant
from tests.conftest import Db, Tenants


async def set_tenant(conn: AsyncConnection, university_id: uuid.UUID) -> None:
    await conn.execute(
        text("SELECT set_config('app.university_id', :u, true)"), {"u": str(university_id)}
    )


async def visible_buildings(conn: AsyncConnection) -> set[uuid.UUID]:
    rows = await conn.execute(text("SELECT id FROM buildings"))
    return {uuid.UUID(str(r[0])) for r in rows}


async def test_without_tenant_nothing_is_visible(app_engine: AsyncEngine, tenants: Tenants) -> None:
    async with app_engine.connect() as conn:
        assert await visible_buildings(conn) == set()
        assert (await conn.execute(text("SELECT count(*) FROM universities"))).scalar_one() == 0


async def test_without_tenant_writes_are_rejected(
    app_engine: AsyncEngine, tenants: Tenants
) -> None:
    async with app_engine.connect() as conn:
        # Default university_id is NULL without a tenant: WITH CHECK rejects it.
        with pytest.raises(DBAPIError, match="row-level security"):
            await conn.execute(text("INSERT INTO buildings (name) VALUES ('x')"))
    async with app_engine.connect() as conn:
        with pytest.raises(DBAPIError, match="row-level security"):
            await conn.execute(
                text("INSERT INTO buildings (name, university_id) VALUES ('x', :u)"),
                {"u": tenants.a},
            )
    async with app_engine.begin() as conn:
        updated = await conn.execute(text("UPDATE buildings SET name = 'hacked'"))
        deleted = await conn.execute(text("DELETE FROM buildings"))
        assert (updated.rowcount, deleted.rowcount) == (0, 0)


async def test_tenant_sees_only_its_rows(app_engine: AsyncEngine, tenants: Tenants) -> None:
    async with app_engine.begin() as conn:
        await set_tenant(conn, tenants.a)
        seen = await visible_buildings(conn)
        assert tenants.building_a in seen
        assert tenants.building_b not in seen
        names = (await conn.execute(text("SELECT slug FROM universities"))).scalars().all()
        assert len(names) == 1


async def test_cannot_insert_into_other_university(
    app_engine: AsyncEngine, tenants: Tenants
) -> None:
    async with app_engine.begin() as conn:
        await set_tenant(conn, tenants.a)
        with pytest.raises(DBAPIError, match="row-level security"):
            await conn.execute(
                text("INSERT INTO buildings (name, university_id) VALUES ('x', :u)"),
                {"u": tenants.b},
            )


async def test_cannot_update_or_delete_other_university(
    app_engine: AsyncEngine, tenants: Tenants
) -> None:
    async with app_engine.begin() as conn:
        await set_tenant(conn, tenants.a)
        updated = await conn.execute(
            text("UPDATE buildings SET name = 'hacked' WHERE id = :id"), {"id": tenants.building_b}
        )
        deleted = await conn.execute(
            text("DELETE FROM buildings WHERE id = :id"), {"id": tenants.building_b}
        )
        assert (updated.rowcount, deleted.rowcount) == (0, 0)
    async with app_engine.begin() as conn:
        await set_tenant(conn, tenants.b)
        name = await conn.execute(
            text("SELECT name FROM buildings WHERE id = :id"), {"id": tenants.building_b}
        )
        assert name.scalar_one() == "Main B"


async def test_cannot_move_row_to_other_university(
    app_engine: AsyncEngine, tenants: Tenants
) -> None:
    async with app_engine.begin() as conn:
        await set_tenant(conn, tenants.a)
        with pytest.raises(DBAPIError, match="row-level security"):
            await conn.execute(
                text("UPDATE buildings SET university_id = :b WHERE id = :id"),
                {"b": tenants.b, "id": tenants.building_a},
            )


async def test_app_role_cannot_write_universities(
    app_engine: AsyncEngine, tenants: Tenants
) -> None:
    async with app_engine.begin() as conn:
        await set_tenant(conn, tenants.a)
        with pytest.raises(DBAPIError, match="permission denied"):
            await conn.execute(text("UPDATE universities SET name = 'x'"))


async def test_tenant_does_not_survive_the_transaction(database: Db, tenants: Tenants) -> None:
    # One pooled connection, reused: exactly what happens between two requests.
    engine = create_async_engine(database.app_url, pool_size=1, max_overflow=0)
    try:
        async with engine.begin() as conn:
            pid = (await conn.execute(text("SELECT pg_backend_pid()"))).scalar_one()
            await set_tenant(conn, tenants.a)
            assert tenants.building_a in await visible_buildings(conn)
        async with engine.connect() as conn:
            assert (await conn.execute(text("SELECT pg_backend_pid()"))).scalar_one() == pid
            setting = await conn.execute(text("SELECT current_setting('app.university_id', true)"))
            assert setting.scalar_one() in (None, "")
            assert await visible_buildings(conn) == set()
        # A rolled-back transaction must not leave the tenant behind either.
        async with engine.connect() as conn:
            await set_tenant(conn, tenants.a)
            await conn.rollback()
            assert await visible_buildings(conn) == set()
    finally:
        await engine.dispose()


async def test_bound_session_reapplies_tenant_after_commit(
    app_engine: AsyncEngine, tenants: Tenants
) -> None:
    async with AsyncSession(app_engine) as session:
        bind_tenant(session, tenants.a)
        session.add(Building(name="Lab A"))
        await session.commit()
        # New transaction after commit: the tenant is applied again, still only A.
        rows = (await session.execute(select(Building.university_id))).scalars().all()
        assert rows
        assert set(rows) == {tenants.a}
        uni = (await session.execute(select(University.id))).scalars().all()
        assert uni == [tenants.a]


async def test_bind_tenant_refuses_to_switch(app_engine: AsyncEngine, tenants: Tenants) -> None:
    async with AsyncSession(app_engine) as session:
        bind_tenant(session, tenants.a)
        with pytest.raises(RuntimeError, match="another university"):
            bind_tenant(session, tenants.b)


async def test_bind_tenant_refuses_mid_transaction(
    app_engine: AsyncEngine, tenants: Tenants
) -> None:
    async with AsyncSession(app_engine) as session:
        await session.execute(text("SELECT 1"))
        with pytest.raises(RuntimeError, match="before the session starts"):
            bind_tenant(session, tenants.a)


async def test_unbound_session_sees_nothing(app_engine: AsyncEngine, tenants: Tenants) -> None:
    async with AsyncSession(app_engine) as session:
        assert (await session.execute(select(Building))).scalars().all() == []


async def test_app_role_cannot_bypass_rls(app_engine: AsyncEngine) -> None:
    async with app_engine.connect() as conn:
        row = (
            await conn.execute(
                text("SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user")
            )
        ).one()
        assert (row.rolsuper, row.rolbypassrls) == (False, False)
        assert await role_problems(conn) == []
    async with app_engine.connect() as conn:
        # Turning row security off is refused for a role without BYPASSRLS.
        await conn.execute(text("SET row_security = off"))
        with pytest.raises(DBAPIError, match="row-level security"):
            await conn.execute(text("SELECT id FROM buildings"))
    async with app_engine.connect() as conn:
        with pytest.raises(DBAPIError, match="must be owner"):
            await conn.execute(text("ALTER TABLE buildings DISABLE ROW LEVEL SECURITY"))
    async with app_engine.connect() as conn:
        with pytest.raises(DBAPIError, match="must be owner"):
            await conn.execute(text("DROP POLICY tenant_isolation ON buildings"))


async def test_owner_role_is_forced_too(owner_engine: AsyncEngine, tenants: Tenants) -> None:
    # FORCE ROW LEVEL SECURITY: even the table owner sees nothing without a tenant.
    async with owner_engine.connect() as conn:
        assert await visible_buildings(conn) == set()
        assert "owns tables (or is a member of their owner)" in await role_problems(conn)


async def test_app_role_cannot_change_schema(app_engine: AsyncEngine) -> None:
    async with app_engine.connect() as conn:
        with pytest.raises(DBAPIError, match="permission denied"):
            await conn.execute(text("CREATE TABLE sneaky (id int)"))
    async with app_engine.connect() as conn:
        with pytest.raises(DBAPIError, match="permission denied"):
            await conn.execute(text("CREATE TEMP TABLE sneaky (id int)"))
