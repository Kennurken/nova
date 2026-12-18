"""Create the database and its two roles. Run once per environment as a superuser.

    uv run python -m app.db.bootstrap

Reads `DB_ADMIN_URL` (superuser), `DB_NAME`, `DB_OWNER_ROLE`, `DB_OWNER_PASSWORD`,
`DB_APP_PASSWORD`, and from the app settings `DB_APP_ROLE` and the role's timeouts
(`DB_STATEMENT_TIMEOUT`, `DB_LOCK_TIMEOUT`, `DB_IDLE_IN_TRANSACTION_TIMEOUT`). Idempotent:
existing roles get their attributes, passwords and timeouts reset, an existing database
is kept.

- owner role: owns the schema and every table, runs migrations. Not a superuser, no
  timeouts: a migration may legitimately run long.
- app role: what the API connects as. Not a superuser, no BYPASSRLS, owns nothing,
  gets per-table privileges from migrations only. Every session it opens starts with
  `statement_timeout`, `lock_timeout` and `idle_in_transaction_session_timeout` set
  (OPT-007); bulk work raises them for one transaction only (`allow_long_transaction`).
"""

import asyncio
import os
from dataclasses import dataclass

import asyncpg  # type: ignore[import-untyped]

from app.settings import (
    DEFAULT_IDLE_IN_TRANSACTION_TIMEOUT,
    DEFAULT_LOCK_TIMEOUT,
    DEFAULT_STATEMENT_TIMEOUT,
    check_pg_duration,
    get_settings,
)


def _ident(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


_ROLE_ATTRS = "LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS"


@dataclass(frozen=True)
class BootstrapConfig:
    admin_dsn: str  # superuser, plain postgresql:// DSN
    db_name: str
    owner_role: str
    owner_password: str
    app_role: str
    app_password: str
    # Set on the app role for every database (ALTER ROLE ... SET), Postgres durations.
    statement_timeout: str = DEFAULT_STATEMENT_TIMEOUT
    lock_timeout: str = DEFAULT_LOCK_TIMEOUT
    idle_in_transaction_session_timeout: str = DEFAULT_IDLE_IN_TRANSACTION_TIMEOUT

    @classmethod
    def from_env(cls) -> "BootstrapConfig":
        settings = get_settings()
        return cls(
            admin_dsn=os.environ["DB_ADMIN_URL"],
            db_name=os.environ.get("DB_NAME", "nova"),
            owner_role=os.environ.get("DB_OWNER_ROLE", "nova_owner"),
            owner_password=os.environ["DB_OWNER_PASSWORD"],
            app_role=settings.db_app_role,
            app_password=os.environ["DB_APP_PASSWORD"],
            statement_timeout=settings.db_statement_timeout,
            lock_timeout=settings.db_lock_timeout,
            idle_in_transaction_session_timeout=settings.db_idle_in_transaction_timeout,
        )

    def app_role_timeouts(self) -> dict[str, str]:
        return {
            "statement_timeout": check_pg_duration(self.statement_timeout),
            "lock_timeout": check_pg_duration(self.lock_timeout),
            "idle_in_transaction_session_timeout": check_pg_duration(
                self.idle_in_transaction_session_timeout
            ),
        }


async def _ensure_role(conn: asyncpg.Connection, role: str, password: str, extra: str) -> None:
    exists = await conn.fetchval("SELECT 1 FROM pg_roles WHERE rolname = $1", role)
    verb = "ALTER" if exists else "CREATE"
    await conn.execute(
        f"{verb} ROLE {_ident(role)} {_ROLE_ATTRS} {extra} PASSWORD {_literal(password)}"
    )


async def bootstrap(cfg: BootstrapConfig, *, recreate: bool = False) -> None:
    db, owner, app = _ident(cfg.db_name), _ident(cfg.owner_role), _ident(cfg.app_role)
    admin = await asyncpg.connect(cfg.admin_dsn)
    try:
        await _ensure_role(admin, cfg.owner_role, cfg.owner_password, "INHERIT")
        # NOINHERIT: even if someone grants it a role later, it does not gain privileges.
        await _ensure_role(admin, cfg.app_role, cfg.app_password, "NOINHERIT")
        # Role defaults, applied at the start of each new session of the role; a second
        # run simply overwrites them. Sessions already open keep their old values.
        for name, value in cfg.app_role_timeouts().items():
            await admin.execute(f"ALTER ROLE {app} SET {name} = {_literal(value)}")
        if recreate:
            await admin.execute(f"DROP DATABASE IF EXISTS {db} WITH (FORCE)")
        if not await admin.fetchval("SELECT 1 FROM pg_database WHERE datname = $1", cfg.db_name):
            await admin.execute(f"CREATE DATABASE {db} OWNER {owner} ENCODING 'UTF8'")
        await admin.execute(f"REVOKE ALL ON DATABASE {db} FROM PUBLIC")
        await admin.execute(f"GRANT CONNECT ON DATABASE {db} TO {app}")
    finally:
        await admin.close()

    inside = await asyncpg.connect(cfg.admin_dsn, database=cfg.db_name)
    try:
        await inside.execute(f"ALTER SCHEMA public OWNER TO {owner}")
        await inside.execute("REVOKE ALL ON SCHEMA public FROM PUBLIC")
        await inside.execute(f"GRANT USAGE ON SCHEMA public TO {app}")
        # Functions are executable by PUBLIC by default; keep only explicit grants.
        await inside.execute(
            f"ALTER DEFAULT PRIVILEGES FOR ROLE {owner} REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC"
        )
    finally:
        await inside.close()


def main() -> None:
    asyncio.run(bootstrap(BootstrapConfig.from_env()))
    print("database and roles are ready")


if __name__ == "__main__":
    main()
