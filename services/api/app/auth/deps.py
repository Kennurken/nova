"""Who is calling: the verified principal, role checks and the tenant session.

Every request with an access token re-checks its device session in the database, so
sign-out, revocation, deactivation and role changes take effect immediately.
"""

import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.realm import realm_for, transaction
from app.auth.roles import PLATFORM_ADMIN, UniversityRole, is_at_least
from app.db.session import bind_tenant, get_sessionmaker
from app.errors import ApiError
from app.grades import live
from app.security.tokens import PrincipalKind, decode_access_token

_bearer = HTTPBearer(auto_error=False, description="Access token from /auth/login")

UNAUTHENTICATED = ApiError(401, "unauthenticated", "Authentication required")
FORBIDDEN = ApiError(403, "forbidden", "Not allowed")


@dataclass(frozen=True)
class Principal:
    kind: PrincipalKind
    account_id: uuid.UUID
    session_id: uuid.UUID
    university_id: uuid.UUID | None
    role: str  # a university role, or platform_admin
    login: str
    # The access token's expiry; None for actors that are not a request (CLI, seeding).
    token_expires_at: datetime | None = None

    @property
    def is_platform(self) -> bool:
        return self.kind == "platform"


async def get_principal(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
) -> Principal:
    if credentials is None:
        raise UNAUTHENTICATED
    claims = decode_access_token(credentials.credentials)
    account = await _live_account(
        claims.kind, claims.subject, claims.session_id, claims.university_id
    )
    if account is None:
        raise ApiError(401, "session_expired", "Session expired, sign in again")
    realm = realm_for(claims.kind)
    return Principal(
        kind=claims.kind,
        account_id=account.id,
        session_id=claims.session_id,
        university_id=claims.university_id,
        role=realm.role_of(account),
        login=account.login,
        token_expires_at=claims.expires_at,
    )


async def _live_account(
    kind: PrincipalKind,
    account_id: uuid.UUID,
    session_id: uuid.UUID,
    university_id: uuid.UUID | None,
) -> Any | None:
    """The account, if its session is not revoked or idle and the account is active."""
    realm = realm_for(kind)
    async with transaction(university_id) as db:
        row = (
            await db.execute(
                select(realm.account)
                .join(realm.session, realm.owner_column() == realm.account.id)
                .where(
                    realm.session.id == session_id,
                    realm.account.id == account_id,
                    realm.session.revoked_at.is_(None),
                    realm.session.idle_expires_at > datetime.now(UTC),
                    realm.account.is_active.is_(True),
                )
            )
        ).first()
    return row[0] if row is not None else None


async def session_still_valid(principal: Principal) -> bool:
    """Re-check a principal during a long-lived response (DF15 stream): the session may
    have been revoked or the account switched off since the request began."""
    return (
        await _live_account(
            principal.kind, principal.account_id, principal.session_id, principal.university_id
        )
        is not None
    )


CurrentPrincipal = Annotated[Principal, Depends(get_principal)]


async def get_current_user(principal: CurrentPrincipal) -> Principal:
    """A person of a university. The platform admin never passes this check."""
    if principal.is_platform or principal.university_id is None:
        raise FORBIDDEN
    return principal


CurrentUser = Annotated[Principal, Depends(get_current_user)]


async def get_current_university_id(user: CurrentUser) -> uuid.UUID:
    if user.university_id is None:  # unreachable: get_current_user checks it
        raise FORBIDDEN
    return user.university_id


async def get_tenant_session(
    university_id: Annotated[uuid.UUID, Depends(get_current_university_id)],
) -> AsyncIterator[AsyncSession]:
    """Session scoped to the caller's university; commits if the request succeeds."""
    async with get_sessionmaker()() as session:
        bind_tenant(session, university_id)
        try:
            async with session.begin():
                yield session
        except BaseException:
            live.discard_after_commit(session)
            raise
        # Committed: now announce what it changed (DF15), never before.
        await live.run_after_commit(session)


# scope="function": the dependency exits (and commits) right after the endpoint returns
# and before the response is built, so a failed commit becomes an error response,
# never a 2xx. The default "request" scope would commit after the response is sent.
TenantSession = Annotated[AsyncSession, Depends(get_tenant_session, scope="function")]


def require_role(minimum: UniversityRole) -> Callable[[Principal], Awaitable[Principal]]:
    """Dependency: a university person with `minimum` or a more senior role.

    Coarse check only; per-resource permissions are step AS2.
    """

    async def check(user: CurrentUser) -> Principal:
        if not is_at_least(user.role, minimum):  # type: ignore[arg-type]  # validated role
            raise FORBIDDEN
        return user

    return check


def require_roles(*roles: UniversityRole) -> Callable[[Principal], Awaitable[Principal]]:
    """Dependency: a university person holding exactly one of `roles`."""

    async def check(user: CurrentUser) -> Principal:
        if user.role not in roles:
            raise FORBIDDEN
        return user

    return check


async def get_platform_admin(principal: CurrentPrincipal) -> Principal:
    if not principal.is_platform or principal.role != PLATFORM_ADMIN:
        raise FORBIDDEN
    return principal


PlatformAdminPrincipal = Annotated[Principal, Depends(get_platform_admin)]
UniversityAdmin = Annotated[Principal, Depends(require_role("university_admin"))]
