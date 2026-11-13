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
from app.errors import ApiError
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


async def get_session() -> AsyncIterator[AsyncSession]:
    """Session without a tenant: only non-tenant data is reachable."""
    async with get_sessionmaker()() as session:
        yield session


async def get_current_university_id() -> uuid.UUID:
    """The university of the authenticated caller.

    Step B1 overrides this with the value from the access token. Until then there is no
    authentication, so tenant endpoints fail closed.
    """
    raise ApiError(401, "unauthenticated", "Authentication required")


async def get_tenant_session(
    university_id: Annotated[uuid.UUID, Depends(get_current_university_id)],
) -> AsyncIterator[AsyncSession]:
    """Session scoped to the caller's university; commits if the request succeeds."""
    async with get_sessionmaker()() as session:
        bind_tenant(session, university_id)
        async with session.begin():
            yield session


DbSession = Annotated[AsyncSession, Depends(get_session)]
# scope="function": the dependency exits (and commits) right after the endpoint returns
# and before the response is built, so a failed commit becomes an error response,
# never a 2xx. The default "request" scope would commit after the response is sent.
TenantSession = Annotated[AsyncSession, Depends(get_tenant_session, scope="function")]
