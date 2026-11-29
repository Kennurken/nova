"""Accounts, device sessions and the auth audit log.

University people (`users`, `user_sessions`, `auth_events`) are tenant tables with RLS.
The platform admin lives in separate tables with no `university_id`
(`platform_admins`, `platform_sessions`, `platform_auth_events`), so no platform row can
ever satisfy a tenant policy, and no tenant row is reachable from a platform request.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.auth.roles import UNIVERSITY_ROLES
from app.db.base import Base, TenantMixin, TimestampMixin, UuidPkMixin

_ROLE_LIST = ", ".join(f"'{r}'" for r in UNIVERSITY_ROLES)


class AccountMixin:
    login: Mapped[str] = mapped_column(String(128))
    # NULL is reserved for accounts that will sign in through university SSO later.
    password_hash: Mapped[str | None] = mapped_column(Text)
    must_change_password: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    password_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=text("true"))
    # TOTP secret stays in plain text until AS5 adds encryption at rest.
    totp_secret: Mapped[str | None] = mapped_column(Text)
    totp_enabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    totp_last_counter: Mapped[int | None] = mapped_column(BigInteger)
    recovery_code_hashes: Mapped[list[str]] = mapped_column(
        ARRAY(Text), server_default=text("'{}'::text[]")
    )
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SessionMixin:
    refresh_hash: Mapped[str] = mapped_column(String(64))
    previous_refresh_hash: Mapped[str | None] = mapped_column(String(64))
    device_name: Mapped[str | None] = mapped_column(String(100))
    user_agent: Mapped[str | None] = mapped_column(String(300))
    ip: Mapped[str | None] = mapped_column(String(45))
    last_used_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    idle_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    absolute_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoke_reason: Mapped[str | None] = mapped_column(String(32))


class AuthEventMixin:
    """Append-only: the app role has SELECT and INSERT only."""

    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    event: Mapped[str] = mapped_column(String(48))
    subject_id: Mapped[uuid.UUID | None] = mapped_column()  # whose account
    actor_id: Mapped[uuid.UUID | None] = mapped_column()  # who did it
    actor_kind: Mapped[str | None] = mapped_column(String(16))  # user | platform
    ip: Mapped[str | None] = mapped_column(String(45))
    user_agent: Mapped[str | None] = mapped_column(String(300))
    details: Mapped[dict[str, Any]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))


class User(UuidPkMixin, TenantMixin, TimestampMixin, AccountMixin, Base):
    __tablename__ = "users"
    __table_args__ = (
        UniqueConstraint("university_id", "login", name="uq_users_login"),
        # Target of tenant-consistent foreign keys: (university_id, user_id).
        UniqueConstraint("university_id", "id", name="uq_users_tenant_id"),
        UniqueConstraint(
            "university_id", "auth_provider", "external_subject", name="uq_users_external_subject"
        ),
        CheckConstraint(f"role IN ({_ROLE_LIST})", name="role"),
        CheckConstraint("login = lower(login)", name="login_lowercase"),
    )

    role: Mapped[str] = mapped_column(String(32))
    # The only personal data besides the login (B2 import). NULL for accounts issued by hand.
    full_name: Mapped[str | None] = mapped_column(String(200))
    # Room for university SSO (Q5): `password` today; later e.g. `saml`/`oidc` + subject.
    auth_provider: Mapped[str] = mapped_column(String(32), server_default=text("'password'"))
    external_subject: Mapped[str | None] = mapped_column(String(255))


class UserSession(UuidPkMixin, TenantMixin, TimestampMixin, SessionMixin, Base):
    __tablename__ = "user_sessions"
    __table_args__ = (
        # Composite key: a session can only point at a user of the same university.
        ForeignKeyConstraint(
            ["university_id", "user_id"],
            ["users.university_id", "users.id"],
            name="fk_user_sessions_user_same_university",
            ondelete="CASCADE",
        ),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(index=True)


class AuthEvent(UuidPkMixin, TenantMixin, AuthEventMixin, Base):
    __tablename__ = "auth_events"


class PlatformAdmin(UuidPkMixin, TimestampMixin, AccountMixin, Base):
    __tablename__ = "platform_admins"
    __table_args__ = (
        UniqueConstraint("login", name="uq_platform_admins_login"),
        CheckConstraint("login = lower(login)", name="login_lowercase"),
    )


class PlatformSession(UuidPkMixin, TimestampMixin, SessionMixin, Base):
    __tablename__ = "platform_sessions"

    admin_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("platform_admins.id", ondelete="CASCADE"), index=True
    )


class PlatformAuthEvent(UuidPkMixin, AuthEventMixin, Base):
    """Platform admin events and sign-in failures for an unknown university."""

    __tablename__ = "platform_auth_events"
