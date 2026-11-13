"""The shared fixture itself: the fictional campus loads under RLS."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.conftest import Tenants
from tests.structure_helpers import seed_campus, set_tenant


async def test_seed_campus(
    app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    campus = await seed_campus(app_engine, owner_engine, tenants.a, tenants.building_a)
    async with app_engine.begin() as conn:
        await set_tenant(conn, tenants.b)
        assert (await conn.execute(text("SELECT count(*) FROM lessons"))).scalar_one() == 0
        await set_tenant(conn, tenants.a)
        assert (await conn.execute(text("SELECT count(*) FROM lessons"))).scalar_one() == 4
    assert campus.student_a1.university_slug == campus.slug
