"""University admin: issue accounts, reset passwords and 2FA, change roles.

Runs entirely in the admin's own university (TenantSession, RLS). The university admin
role itself is assigned only by the platform.
"""

import re
import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import service
from app.auth.deps import TenantSession, UniversityAdmin
from app.auth.models import User
from app.auth.realm import USERS, ClientInfo, audit
from app.auth.roles import ADMIN_ASSIGNED_ONLY_BY_PLATFORM, UniversityRole
from app.errors import ApiError, ErrorBody
from app.security import passwords

router = APIRouter(
    prefix="/admin/users",
    tags=["admin"],
    responses={401: {"model": ErrorBody}, 403: {"model": ErrorBody}, 404: {"model": ErrorBody}},
)

LOGIN_PATTERN = re.compile(r"^[a-z0-9][a-z0-9._-]{2,63}$")
NOT_FOUND = ApiError(404, "not_found", "Not found")
ROLE_NOT_ASSIGNABLE = ApiError(403, "role_not_assignable", "This role is assigned by the platform")


class UserOut(BaseModel):
    id: uuid.UUID
    login: str
    role: str
    is_active: bool
    must_change_password: bool
    totp_enabled: bool
    created_at: datetime


def _out(user: User) -> UserOut:
    return UserOut(
        id=user.id,
        login=user.login,
        role=user.role,
        is_active=user.is_active,
        must_change_password=user.must_change_password,
        totp_enabled=user.totp_enabled_at is not None,
        created_at=user.created_at,
    )


class CreateUserRequest(BaseModel):
    login: Annotated[str, Field(min_length=3, max_length=64)]
    role: UniversityRole


class IssuedCredentials(BaseModel):
    user: UserOut
    temporary_password: str = Field(description="Shown once; the user must change it")


async def _target(db: AsyncSession, admin_id: uuid.UUID, user_id: uuid.UUID) -> User:
    if user_id == admin_id:
        raise ApiError(403, "cannot_target_self", "Use your own account settings")
    user = await db.get(User, user_id, with_for_update=True)
    if user is None:
        raise NOT_FOUND
    # Another university admin is managed by the platform, not by a peer.
    if user.role == ADMIN_ASSIGNED_ONLY_BY_PLATFORM:
        raise ROLE_NOT_ASSIGNABLE
    return user


@router.get("", summary="Users of my university")
async def list_users(admin: UniversityAdmin, db: TenantSession) -> list[UserOut]:
    rows = (await db.execute(select(User).order_by(User.login))).scalars()
    return [_out(u) for u in rows]


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={409: {"model": ErrorBody}, 422: {"model": ErrorBody}},
    summary="Issue an account with a temporary password",
)
async def create_user(
    body: CreateUserRequest, admin: UniversityAdmin, db: TenantSession, request: Request
) -> IssuedCredentials:
    login = service.normalize_login(body.login)
    if not LOGIN_PATTERN.match(login):
        raise ApiError(422, "invalid_login", "Login may use a-z, 0-9, dot, dash, underscore")
    if body.role == ADMIN_ASSIGNED_ONLY_BY_PLATFORM:
        raise ROLE_NOT_ASSIGNABLE
    temporary = passwords.generate_temporary_password()
    user = User(
        login=login,
        role=body.role,
        password_hash=passwords.hash_password(temporary),
        must_change_password=True,
    )
    db.add(user)
    try:
        async with db.begin_nested():
            await db.flush()
    except IntegrityError as exc:
        raise ApiError(409, "login_taken", "This login is already used") from exc
    await db.refresh(user)
    audit(
        db,
        USERS,
        "account_created",
        ClientInfo.of(request),
        subject_id=user.id,
        actor_id=admin.account_id,
        actor_kind="user",
        role=body.role,
    )
    return IssuedCredentials(user=_out(user), temporary_password=temporary)


@router.post("/{user_id}/reset-password", summary="Issue a new temporary password")
async def reset_password(
    user_id: uuid.UUID, admin: UniversityAdmin, db: TenantSession, request: Request
) -> IssuedCredentials:
    user = await _target(db, admin.account_id, user_id)
    temporary = passwords.generate_temporary_password()
    user.password_hash = passwords.hash_password(temporary)
    user.must_change_password = True
    user.updated_at = func.now()
    revoked = await service.revoke_sessions(db, USERS, user.id, "password_reset")
    audit(
        db,
        USERS,
        "password_reset",
        ClientInfo.of(request),
        subject_id=user.id,
        actor_id=admin.account_id,
        actor_kind="user",
        revoked=revoked,
    )
    await db.flush()
    await db.refresh(user)
    return IssuedCredentials(user=_out(user), temporary_password=temporary)


class RoleChange(BaseModel):
    role: UniversityRole


@router.patch("/{user_id}/role", summary="Change a user's role; signs the user out")
async def change_role(
    user_id: uuid.UUID,
    body: RoleChange,
    admin: UniversityAdmin,
    db: TenantSession,
    request: Request,
) -> UserOut:
    user = await _target(db, admin.account_id, user_id)
    if ADMIN_ASSIGNED_ONLY_BY_PLATFORM in (body.role, user.role):
        raise ROLE_NOT_ASSIGNABLE
    previous = user.role
    if previous != body.role:
        user.role = body.role
        user.updated_at = func.now()
        # New rights (and a possible 2FA requirement) apply from the next sign-in.
        revoked = await service.revoke_sessions(db, USERS, user.id, "role_changed")
        audit(
            db,
            USERS,
            "role_changed",
            ClientInfo.of(request),
            subject_id=user.id,
            actor_id=admin.account_id,
            actor_kind="user",
            previous=previous,
            role=body.role,
            revoked=revoked,
        )
    await db.flush()
    await db.refresh(user)
    return _out(user)


@router.post(
    "/{user_id}/reset-totp",
    summary="Turn off a lost second factor; the user enrols again at next sign-in",
)
async def reset_totp(
    user_id: uuid.UUID, admin: UniversityAdmin, db: TenantSession, request: Request
) -> UserOut:
    user = await _target(db, admin.account_id, user_id)
    user.totp_secret = None
    user.totp_enabled_at = None
    user.totp_last_counter = None
    user.recovery_code_hashes = []
    user.updated_at = func.now()
    revoked = await service.revoke_sessions(db, USERS, user.id, "totp_reset")
    audit(
        db,
        USERS,
        "totp_reset",
        ClientInfo.of(request),
        subject_id=user.id,
        actor_id=admin.account_id,
        actor_kind="user",
        revoked=revoked,
    )
    await db.flush()
    await db.refresh(user)
    return _out(user)
