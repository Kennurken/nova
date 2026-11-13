"""Issuing university accounts: the single path for the admin screen and the B2 import.

An account always starts with a temporary password that must be changed at first
sign-in, and its creation is always written to `auth_events`.
"""

import re
import uuid
from typing import Any, Final

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.models import User
from app.auth.realm import USERS, ClientInfo, audit
from app.auth.roles import ADMIN_ASSIGNED_ONLY_BY_PLATFORM, UNIVERSITY_ROLES
from app.auth.service import normalize_login
from app.errors import ApiError
from app.security import passwords

LOGIN_PATTERN: Final = re.compile(r"^[a-z0-9][a-z0-9._-]{2,63}$")
FULL_NAME_MAX: Final = 200

INVALID_LOGIN: Final = ApiError(
    422, "invalid_login", "Login may use a-z, 0-9, dot, dash, underscore"
)
ROLE_NOT_ASSIGNABLE: Final = ApiError(
    403, "role_not_assignable", "This role is assigned by the platform"
)
LOGIN_TAKEN: Final = ApiError(409, "login_taken", "This login is already used")


def valid_login(login: str) -> bool:
    """`login` must already be normalized with `normalize_login`."""
    return LOGIN_PATTERN.match(login) is not None


def new_temporary_password() -> tuple[str, str]:
    """A temporary password and its Argon2id hash.

    Hashing is slow on purpose (about 20 ms): for many accounts call this from a worker
    thread (`asyncio.to_thread`), never in a loop on the event loop.
    """
    temporary = passwords.generate_temporary_password()
    return temporary, passwords.hash_password(temporary)


async def issue_account(
    db: AsyncSession,
    *,
    login: str,
    role: str,
    password_hash: str,
    actor_id: uuid.UUID,
    client: ClientInfo | None,
    full_name: str | None = None,
    **audit_details: Any,
) -> User:
    """Create one account in the current university and audit it.

    Raises `invalid_login`, `role_not_assignable` or `login_taken`. The caller keeps
    the temporary password and shows it once.
    """
    login = normalize_login(login)
    if not valid_login(login):
        raise INVALID_LOGIN
    if role not in UNIVERSITY_ROLES or role == ADMIN_ASSIGNED_ONLY_BY_PLATFORM:
        raise ROLE_NOT_ASSIGNABLE
    user = User(
        login=login,
        role=role,
        full_name=full_name,
        password_hash=password_hash,
        must_change_password=True,
    )
    db.add(user)
    try:
        async with db.begin_nested():
            await db.flush()
    except IntegrityError as exc:
        raise LOGIN_TAKEN from exc
    await db.refresh(user)
    audit(
        db,
        USERS,
        "account_created",
        client,
        subject_id=user.id,
        actor_id=actor_id,
        actor_kind="user",
        role=role,
        **audit_details,
    )
    return user
