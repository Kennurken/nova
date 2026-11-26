"""Refuse to run as a database role that could bypass Row-Level Security."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection

_PRIVILEGES = text(
    """
    SELECT r.rolsuper, r.rolbypassrls,
           EXISTS (
               SELECT 1 FROM pg_class c
               JOIN pg_namespace n ON n.oid = c.relnamespace
               WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
                 AND pg_has_role(current_user, c.relowner, 'USAGE')
           ) AS owns_tables
    FROM pg_roles r WHERE r.rolname = current_user
    """
)


async def role_problems(conn: AsyncConnection) -> list[str]:
    """Reasons the current role must not serve requests; empty when it is safe."""
    row = (await conn.execute(_PRIVILEGES)).one()
    problems = []
    if row.rolsuper:
        problems.append("is a superuser")
    if row.rolbypassrls:
        problems.append("has BYPASSRLS")
    if row.owns_tables:
        problems.append("owns tables (or is a member of their owner)")
    return problems
