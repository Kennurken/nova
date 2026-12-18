"""The two kinds of principal share one sign-in flow but never share tables.

`USERS` works on tenant tables inside one university (RLS); `PLATFORM` works on the
platform tables and never sets a tenant.
"""

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.models import (
    AuthEvent,
    PlatformAdmin,
    PlatformAuthEvent,
    PlatformSession,
    User,
    UserSession,
)
from app.auth.roles import PLATFORM_ADMIN, totp_required
from app.db.session import bind_tenant, get_sessionmaker
from app.security.client_ip import client_ip
from app.security.tokens import PrincipalKind
from app.settings import get_settings


@dataclass(frozen=True)
class Realm:
    kind: PrincipalKind
    account: Any  # User | PlatformAdmin
    session: Any  # UserSession | PlatformSession
    event: Any  # AuthEvent | PlatformAuthEvent
    session_owner: str  # FK column on the session table

    def role_of(self, account: Any) -> str:
        return str(account.role) if self.kind == "user" else PLATFORM_ADMIN

    def requires_totp(self, account: Any) -> bool:
        if self.kind == "platform":
            return True
        return totp_required(account.role) and not get_settings().demo_staff_without_totp

    def owner_column(self) -> Any:
        return getattr(self.session, self.session_owner)


USERS = Realm("user", User, UserSession, AuthEvent, "user_id")
PLATFORM = Realm("platform", PlatformAdmin, PlatformSession, PlatformAuthEvent, "admin_id")


def realm_for(kind: PrincipalKind) -> Realm:
    return USERS if kind == "user" else PLATFORM


@asynccontextmanager
async def transaction(university_id: uuid.UUID | None) -> AsyncIterator[AsyncSession]:
    """One transaction, scoped to a university when `university_id` is given."""
    async with get_sessionmaker()() as session:
        if university_id is not None:
            bind_tenant(session, university_id)
        async with session.begin():
            yield session


@dataclass(frozen=True)
class ClientInfo:
    ip: str | None
    user_agent: str | None

    @classmethod
    def of(cls, request: Request) -> "ClientInfo":
        agent = request.headers.get("user-agent")
        peer = request.client.host if request.client else None
        return cls(
            ip=client_ip(peer, request.headers),  # CF-Connecting-IP only from Cloudflare
            user_agent=agent[:300] if agent else None,
        )


def audit(
    session: AsyncSession,
    realm: Realm,
    event: str,
    client: ClientInfo | None = None,
    *,
    subject_id: uuid.UUID | None = None,
    actor_id: uuid.UUID | None = None,
    actor_kind: str | None = None,
    **details: Any,
) -> None:
    """Append one security event. Tenant events land in the current university."""
    session.add(
        realm.event(
            event=event,
            subject_id=subject_id,
            actor_id=actor_id if actor_id is not None else subject_id,
            actor_kind=actor_kind or (realm.kind if subject_id else None),
            ip=client.ip if client else None,
            user_agent=client.user_agent if client else None,
            details=details,
        )
    )
