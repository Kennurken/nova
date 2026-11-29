"""`python -m app.cli seed-demo`: the fictional demo university in one command.

Idempotent. The university and its admin are found by slug and login; the structure
goes through the import engine, whose natural keys make a second run change nothing.

Credentials are set only for accounts this run created (or for every demo account with
`reset_credentials`): one shared demo password, no forced change, and a TOTP secret for
each role that requires the second factor. They are returned once to be printed and
are never stored anywhere else. Refuses to run outside development unless forced.
"""

import asyncio
import hashlib
import json
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Final

from sqlalchemy import func, select, text

from app.auth import service
from app.auth.deps import Principal
from app.auth.models import User
from app.auth.realm import USERS, audit, transaction
from app.auth.roles import totp_required
from app.demo import data
from app.security import passwords, totp
from app.settings import get_settings
from app.structure.imports import engine
from app.structure.imports.spec import SHEETS_BY_NAME, ParsedFile, Row

SAFE_ENVIRONMENTS: Final = frozenset({"development", "test"})


class NotAllowedHere(SystemExit):
    pass


@dataclass(frozen=True)
class DemoAccount:
    login: str
    role: str
    totp_uri: str | None  # otpauth:// for an authenticator app, None if no TOTP

    def __repr__(self) -> str:  # the URI holds the secret
        return f"DemoAccount(login={self.login!r}, role={self.role!r})"


@dataclass
class SeedResult:
    university_id: uuid.UUID
    university_created: bool
    counts: dict[str, engine.Counts]
    password: str | None = None  # None: no account got new credentials
    accounts: list[DemoAccount] = field(default_factory=list)


def check_environment(*, force: bool) -> None:
    environment = get_settings().environment
    if environment not in SAFE_ENVIRONMENTS and not force:
        raise NotAllowedHere(
            f"seed-demo writes a fictional university; ENVIRONMENT={environment!r} is not"
            " development. Pass --i-know-this-is-not-prod to run it anyway."
        )


def parsed_file() -> ParsedFile:
    """The demo rows as if they came from an uploaded workbook."""
    rows = data.sheets()
    sheets = {
        name: [
            Row(number, {column: values.get(column, "") for column in spec.column_names})
            for number, values in enumerate(rows[name], start=2)
        ]
        for name, spec in SHEETS_BY_NAME.items()
        if name in rows
    }
    digest = hashlib.sha256(json.dumps(rows, ensure_ascii=False, sort_keys=True).encode())
    return ParsedFile(format="xlsx", sha256=digest.hexdigest(), sheets=sheets)


async def _university() -> tuple[uuid.UUID, bool]:
    async with transaction(None) as db:
        found = (
            await db.execute(
                text("SELECT id FROM platform_list_universities() WHERE slug = :s"),
                {"s": data.SLUG},
            )
        ).scalar_one_or_none()
        if found is not None:
            return uuid.UUID(str(found)), False
        created = (
            await db.execute(select(func.platform_create_university(data.SLUG, data.NAME)))
        ).scalar_one()
        return uuid.UUID(str(created)), True


async def _admin(university_id: uuid.UUID) -> User:
    async with transaction(university_id) as db:
        admin = (
            await db.execute(select(User).where(User.login == data.ADMIN_LOGIN))
        ).scalar_one_or_none()
        if admin is None:
            # The platform function issues a temporary password; the demo one replaces it.
            temporary = passwords.generate_temporary_password()
            await db.execute(
                select(
                    func.platform_create_university_admin(
                        university_id,
                        data.ADMIN_LOGIN,
                        passwords.hash_password(temporary),
                        None,
                    )
                )
            )
            admin = (
                await db.execute(select(User).where(User.login == data.ADMIN_LOGIN))
            ).scalar_one()
        db.expunge(admin)
        return admin


def _set_credentials(user: User, password_hash: str) -> DemoAccount:
    user.password_hash = password_hash
    user.must_change_password = False
    user.password_changed_at = datetime.now(UTC)
    if not totp_required(user.role):  # type: ignore[arg-type]
        user.totp_secret = None
        user.totp_enabled_at = None
        user.totp_last_counter = None
        return DemoAccount(user.login, user.role, None)
    user.totp_secret = totp.new_secret()
    user.totp_enabled_at = datetime.now(UTC)
    user.totp_last_counter = None
    user.recovery_code_hashes = []
    return DemoAccount(user.login, user.role, totp.provisioning_uri(user.totp_secret, user.login))


async def seed_demo(*, reset_credentials: bool = False, force: bool = False) -> SeedResult:
    check_environment(force=force)
    university_id, university_created = await _university()
    admin = await _admin(university_id)
    actor = Principal(
        kind="user",
        account_id=admin.id,
        session_id=uuid.uuid4(),  # no real session: the import only records the actor
        university_id=university_id,
        role=admin.role,
        login=admin.login,
    )
    async with transaction(university_id) as db:
        applied = await engine.apply(
            db, parsed_file(), actor=actor, client=None, file_name="seed-demo"
        )
        if reset_credentials:
            # Only the accounts this file defines: anything added by hand is left alone.
            logins = data.logins()
        else:
            logins = {c.login for c in applied.credentials}
            if admin.must_change_password:  # a fresh admin has the platform's temporary one
                logins.add(data.ADMIN_LOGIN)
        result = SeedResult(university_id, university_created, applied.counts)
        if not logins:
            return result
        users = list(
            (
                await db.execute(
                    select(User).where(User.login.in_(logins)).order_by(User.role, User.login)
                )
            ).scalars()
        )
        result.password = passwords.generate_temporary_password()
        password_hash = await asyncio.to_thread(passwords.hash_password, result.password)
        for user in users:
            result.accounts.append(_set_credentials(user, password_hash))
            # New credentials end every old session, as an admin password reset does.
            await service.revoke_sessions(db, USERS, user.id, "demo_credentials_reset")
            audit(
                db,
                USERS,
                "demo_credentials_set",
                subject_id=user.id,
                actor_id=admin.id,
                actor_kind="cli",
            )
    return result


def report(result: SeedResult) -> str:
    """What the operator sees. Credentials appear here and nowhere else."""
    lines = [
        f"demo university '{data.SLUG}' ({result.university_id})"
        + (" created" if result.university_created else " already there"),
    ]
    for sheet, counts in result.counts.items():
        lines.append(
            f"  {sheet}: {counts.created} created, {counts.updated} updated,"
            f" {counts.unchanged} unchanged"
        )
    if result.password is None:
        lines.append(
            "no new accounts: credentials were shown when they were created."
            " Run with --reset-credentials to issue new ones."
        )
        return "\n".join(lines) + "\n"
    lines += [
        "",
        f"university slug: {data.SLUG}",
        f"password for every account below (shown once): {result.password}",
        f"accounts with new credentials: {len(result.accounts)}",
        "",
        "second factor (add to an authenticator app):",
    ]
    lines += [f"  {a.login} ({a.role}): {a.totp_uri}" for a in result.accounts if a.totp_uri]
    students = [a.login for a in result.accounts if a.totp_uri is None]
    if students:
        lines += ["", f"without TOTP: {len(students)} accounts, e.g. {', '.join(students[:3])}"]
    return "\n".join(lines) + "\n"
