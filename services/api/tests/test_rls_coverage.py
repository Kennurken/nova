"""Every table with a `university_id` column must be a fully protected tenant table.

This is the safety net for later steps: add a tenant table without
`enable_tenant_rls(...)` in its migration and this test fails.
"""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

import app.db.models  # noqa: F401
from app.db.base import Base
from app.db.tenancy import CURRENT_UNIVERSITY_SQL, TENANT_POLICY

_TENANT_TABLES = text(
    """
    SELECT c.relname AS table_name,
           c.relrowsecurity AS rls,
           c.relforcerowsecurity AS forced,
           p.polcmd::text AS cmd,
           pg_get_expr(p.polqual, p.polrelid) AS using_expr,
           pg_get_expr(p.polwithcheck, p.polrelid) AS check_expr,
           p.polpermissive AS permissive
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'university_id'
         AND NOT a.attisdropped
    LEFT JOIN pg_policy p ON p.polrelid = c.oid AND p.polname = :policy
    WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p')
    ORDER BY c.relname
    """
)


async def unprotected_tenant_tables(conn: AsyncConnection) -> dict[str, list[str]]:
    """Map of table name to what is missing; empty when every tenant table is safe."""
    expected = f"(university_id = {CURRENT_UNIVERSITY_SQL})"
    problems: dict[str, list[str]] = {}
    for row in await conn.execute(_TENANT_TABLES, {"policy": TENANT_POLICY}):
        missing = []
        if not row.rls:
            missing.append("ENABLE ROW LEVEL SECURITY")
        if not row.forced:
            missing.append("FORCE ROW LEVEL SECURITY")
        if row.cmd != "*" or not row.permissive:
            missing.append(f"permissive FOR ALL policy {TENANT_POLICY}")
        if row.using_expr != expected:
            missing.append(f"USING {expected}")
        if row.check_expr != expected:
            missing.append(f"WITH CHECK {expected}")
        if missing:
            problems[row.table_name] = missing
    return problems


async def test_every_tenant_table_has_rls(owner_engine: AsyncEngine) -> None:
    async with owner_engine.connect() as conn:
        assert await unprotected_tenant_tables(conn) == {}


async def test_no_restrictive_or_extra_policies_weaken_tenant_tables(
    owner_engine: AsyncEngine,
) -> None:
    # Permissive policies are OR-ed: any extra one on a tenant table could open it up.
    async with owner_engine.connect() as conn:
        rows = await conn.execute(
            text(
                """
                SELECT c.relname, p.polname FROM pg_policy p
                JOIN pg_class c ON c.oid = p.polrelid
                JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'university_id'
                WHERE p.polname <> :policy AND p.polpermissive
                """
            ),
            {"policy": TENANT_POLICY},
        )
        assert rows.all() == []


async def test_every_model_tenant_table_exists_in_database(owner_engine: AsyncEngine) -> None:
    model_tables = {t.name for t in Base.metadata.sorted_tables if "university_id" in t.c}
    assert "buildings" in model_tables
    async with owner_engine.connect() as conn:
        rows = await conn.execute(_TENANT_TABLES, {"policy": TENANT_POLICY})
        db_tables = {r.table_name for r in rows}
    assert model_tables <= db_tables


async def test_checker_catches_an_unprotected_table(owner_engine: AsyncEngine) -> None:
    async with owner_engine.connect() as conn:
        await conn.execute(text("CREATE TABLE leaky (id int, university_id uuid)"))
        try:
            problems = await unprotected_tenant_tables(conn)
        finally:
            await conn.rollback()
    assert "leaky" in problems
    assert "FORCE ROW LEVEL SECURITY" in problems["leaky"]
