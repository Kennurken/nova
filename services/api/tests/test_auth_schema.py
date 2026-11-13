"""Schema guarantees of B1: append-only audit, role names, tenant-consistent keys."""

import re
import uuid
from pathlib import Path

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine

from app.auth.roles import PLATFORM_ADMIN, UNIVERSITY_ROLES
from tests.conftest import Tenants

ROLES_TS = Path(__file__).resolve().parents[3] / "packages" / "types" / "src" / "roles.ts"


def test_roles_match_shared_types() -> None:
    source = ROLES_TS.read_text(encoding="utf-8")
    block = re.search(r"UNIVERSITY_ROLES = \[(.*?)\] as const", source, re.S)
    assert block is not None
    assert tuple(re.findall(r'"([a-z_]+)"', block.group(1))) == UNIVERSITY_ROLES
    assert f'PLATFORM_ADMIN = "{PLATFORM_ADMIN}"' in source


@pytest.mark.parametrize("table", ["auth_events", "platform_auth_events"])
async def test_audit_tables_are_append_only(app_engine: AsyncEngine, table: str) -> None:
    async with app_engine.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT privilege_type FROM information_schema.role_table_grants"
                " WHERE table_name = :t AND grantee = current_user"
            ),
            {"t": table},
        )
        assert {r[0] for r in rows} == {"SELECT", "INSERT"}
    for statement in (
        f"UPDATE {table} SET event = 'x'",
        f"DELETE FROM {table}",
        f"TRUNCATE {table}",
    ):
        async with app_engine.connect() as conn:
            with pytest.raises(DBAPIError, match="permission denied"):
                await conn.execute(text(statement))


async def test_session_cannot_point_at_user_of_another_university(
    app_engine: AsyncEngine, owner_engine: AsyncEngine, tenants: Tenants
) -> None:
    user_b = uuid.uuid4()
    async with app_engine.begin() as conn:
        await conn.execute(
            text("SELECT set_config('app.university_id', :u, true)"), {"u": str(tenants.b)}
        )
        await conn.execute(
            text(
                "INSERT INTO users (id, login, role, password_hash)"
                " VALUES (:id, :l, 'student', 'x')"
            ),
            {"id": user_b, "l": f"b-{user_b.hex[:8]}"},
        )
    async with app_engine.begin() as conn:
        await conn.execute(
            text("SELECT set_config('app.university_id', :u, true)"), {"u": str(tenants.a)}
        )
        with pytest.raises(DBAPIError, match="foreign key"):
            await conn.execute(
                text(
                    "INSERT INTO user_sessions (user_id, refresh_hash, idle_expires_at,"
                    " absolute_expires_at) VALUES (:u, 'h', now(), now())"
                ),
                {"u": user_b},
            )


async def test_definer_functions_are_not_public(app_engine: AsyncEngine) -> None:
    async with app_engine.connect() as conn:
        names = await conn.execute(
            text(
                "SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace"
                " WHERE n.nspname = 'public' AND p.prosecdef"
            )
        )
        assert set(names.scalars()) == {
            "resolve_university_id",
            "platform_list_universities",
            "platform_create_university",
            "platform_create_university_admin",
        }
        # grantee 0 is PUBLIC in an exploded ACL.
        public = await conn.execute(
            text(
                "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace,"
                " aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a"
                " WHERE n.nspname = 'public' AND a.grantee = 0"
            )
        )
        assert public.scalar_one() == 0
