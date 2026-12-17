"""Engine, sessions and the request-scoped tenant.

One request = one session. A tenant session re-applies `app.university_id` with
`set_config(..., true)` at the start of every transaction it opens, so the setting is
always transaction-local: it cannot survive into the next transaction or the next user
of a pooled connection, and a session without a tenant sees no tenant rows at all.
"""

import uuid
from collections.abc import AsyncIterator
from functools import lru_cache
from typing import Annotated

from fastapi import Depends
from sqlalchemy import Connection, event, text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import Session, SessionTransaction

from app.db.tenancy import TENANT_SETTING
from app.settings import get_settings

_TENANT_KEY = "university_id"
_SET_TENANT = text("SELECT set_config(:name, :value, true)")


@lru_cache
def get_engine() -> AsyncEngine:
    return create_async_engine(get_settings().database_url, pool_pre_ping=True)


@lru_cache
def get_sessionmaker() -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(get_engine(), expire_on_commit=False)


@event.listens_for(Session, "after_begin")
def _apply_tenant(session: Session, _tx: SessionTransaction, connection: Connection) -> None:
    university_id = session.info.get(_TENANT_KEY)
    if university_id is not None:
        connection.execute(_SET_TENANT, {"name": TENANT_SETTING, "value": str(university_id)})


def bind_tenant(session: AsyncSession, university_id: uuid.UUID) -> None:
    """Scope `session` to one university, starting with its next transaction.

    Call before the session runs its first statement; the tenant of a session never
    changes once bound.
    """
    current = session.info.get(_TENANT_KEY)
    if current is not None and current != university_id:
        raise RuntimeError("session is already bound to another university")
    if session.in_transaction() and current is None:
        raise RuntimeError("bind the tenant before the session starts a transaction")
    session.info[_TENANT_KEY] = university_id


_LONG_TRANSACTION = text(
    "SELECT set_config('statement_timeout', :limit, true),"
    " set_config('lock_timeout', :limit, true),"
    " set_config('idle_in_transaction_session_timeout', :limit, true)"
)


async def allow_long_transaction(session: AsyncSession) -> None:
    """Raise the app role's timeouts (OPT-007) to `DB_BULK_TIMEOUT` for the current
    transaction only, like `SET LOCAL`: the next transaction on the connection is back
    to the role's limits.

    For bulk work in one transaction: an import hashes the passwords of every new
    account between its statements (idle in transaction), and seeding writes tens of
    thousands of rows. Call it before the statement that may wait or run long.
    """
    await session.execute(_LONG_TRANSACTION, {"limit": get_settings().db_bulk_timeout})


async def get_session() -> AsyncIterator[AsyncSession]:
    """Session without a tenant: only non-tenant data is reachable."""
    async with get_sessionmaker()() as session:
        yield session


DbSession = Annotated[AsyncSession, Depends(get_session)]

# The request-scoped tenant session (TenantSession) lives in app/auth/deps.py: it needs the
# verified caller.
