"""Sign-in flow: password, forced password change, TOTP, device sessions, refresh.

Errors that must still leave an audit record are decided inside the transaction and
raised after it commits.
"""

import unicodedata
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, Final, Literal

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.realm import PLATFORM, USERS, ClientInfo, Realm, audit, realm_for, transaction
from app.errors import ApiError
from app.security import passwords, ratelimit, totp
from app.security.tokens import (
    AccessClaims,
    ChallengeClaims,
    ChallengePurpose,
    decode_challenge_token,
    issue_access_token,
    issue_challenge_token,
    new_refresh_token,
    parse_refresh_token,
    password_fingerprint,
    secrets_equal,
)
from app.settings import get_settings

Status = Literal["ok", "password_change_required", "totp_enrollment_required", "totp_required"]

INVALID_CREDENTIALS = ApiError(401, "invalid_credentials", "Invalid login or password")
INVALID_TOKEN = ApiError(401, "invalid_token", "Invalid or expired token")
INVALID_TOTP = ApiError(401, "invalid_totp_code", "Invalid verification code")

_NEXT_STATUS: dict[ChallengePurpose, Status] = {
    "password_change": "password_change_required",
    "totp_enrollment": "totp_enrollment_required",
    "totp": "totp_required",
}


@dataclass
class Tokens:
    access_token: str
    refresh_token: str
    expires_in: int


@dataclass
class Outcome:
    status: Status
    challenge_token: str | None = None
    tokens: Tokens | None = None
    recovery_codes: list[str] | None = field(default=None)


def normalize_login(login: str) -> str:
    return unicodedata.normalize("NFKC", login).strip().lower()


def _now() -> datetime:
    return datetime.now(UTC)


# --- sessions -----------------------------------------------------------------------


def _open_session(
    db: AsyncSession,
    realm: Realm,
    account: Any,
    university_id: uuid.UUID | None,
    client: ClientInfo,
    device_name: str | None,
    method: str,
) -> Tokens:
    settings = get_settings()
    now = _now()
    session_id = uuid.uuid4()
    refresh = new_refresh_token(university_id, session_id)
    absolute = now + timedelta(days=settings.refresh_absolute_ttl_days)
    db.add(
        realm.session(
            id=session_id,
            **{realm.session_owner: account.id},
            refresh_hash=refresh.secret_hash,
            device_name=device_name,
            user_agent=client.user_agent,
            ip=client.ip,
            last_used_at=now,
            idle_expires_at=min(now + timedelta(days=settings.refresh_idle_ttl_days), absolute),
            absolute_expires_at=absolute,
        )
    )
    audit(
        db,
        realm,
        "login_succeeded",
        client,
        subject_id=account.id,
        session_id=str(session_id),
        method=method,
    )
    access = issue_access_token(
        AccessClaims(realm.kind, account.id, session_id, university_id), realm.role_of(account)
    )
    return Tokens(access, refresh.encode(), settings.access_token_ttl_seconds)


def _challenge(
    realm: Realm,
    account: Any,
    university_id: uuid.UUID | None,
    purpose: ChallengePurpose,
    device_name: str | None,
) -> Outcome:
    token = issue_challenge_token(
        ChallengeClaims(
            realm.kind,
            account.id,
            university_id,
            purpose,
            password_fingerprint(account.password_hash),
            device_name,
        )
    )
    return Outcome(_NEXT_STATUS[purpose], challenge_token=token)


_SECOND_FACTOR_METHODS: Final = frozenset({"totp", "recovery_code"})


def _next_step(
    db: AsyncSession,
    realm: Realm,
    account: Any,
    university_id: uuid.UUID | None,
    client: ClientInfo,
    device_name: str | None,
    method: str,
) -> Outcome:
    """After the password: forced change, then TOTP enrolment or code, then a session."""
    if account.must_change_password:
        return _challenge(realm, account, university_id, "password_change", device_name)
    if account.totp_enabled_at is None and realm.requires_totp(account):
        return _challenge(realm, account, university_id, "totp_enrollment", device_name)
    # Skip the code only when this flow has just proven the second factor.
    if account.totp_enabled_at is not None and method not in _SECOND_FACTOR_METHODS:
        return _challenge(realm, account, university_id, "totp", device_name)
    tokens = _open_session(db, realm, account, university_id, client, device_name, method)
    return Outcome("ok", tokens=tokens)


async def revoke_sessions(
    db: AsyncSession,
    realm: Realm,
    account_id: uuid.UUID,
    reason: str,
    *,
    except_session: uuid.UUID | None = None,
) -> int:
    stmt = (
        update(realm.session)
        .where(realm.owner_column() == account_id, realm.session.revoked_at.is_(None))
        .values(revoked_at=func.now(), revoke_reason=reason)
    )
    if except_session is not None:
        stmt = stmt.where(realm.session.id != except_session)
    result = await db.execute(stmt)
    return int(getattr(result, "rowcount", 0) or 0)


# --- password sign-in ---------------------------------------------------------------


async def _resolve_university(slug: str) -> uuid.UUID | None:
    async with transaction(None) as db:
        value = (await db.execute(select(func.resolve_university_id(slug)))).scalar_one()
    return uuid.UUID(str(value)) if value else None


async def sign_in(
    client: ClientInfo,
    university_slug: str | None,
    login: str,
    password: str,
    device_name: str | None,
) -> Outcome:
    """`university_slug=None` signs in a platform admin."""
    settings = get_settings()
    login = normalize_login(login)
    scope = f"u:{university_slug.lower()}" if university_slug else "platform"
    account_key = ratelimit.account_key(scope, login)
    ip_key = ratelimit.ip_key(client.ip or "unknown")
    await ratelimit.ensure_allowed(
        (account_key, settings.login_max_failures_per_account),
        (ip_key, settings.login_max_failures_per_ip),
    )

    realm = USERS if university_slug else PLATFORM
    university_id = await _resolve_university(university_slug) if university_slug else None

    if university_slug and university_id is None:
        passwords.verify_password(None, password)  # same work as a real check
        async with transaction(None) as db:
            audit(
                db,
                PLATFORM,
                "login_failed",
                client,
                reason="unknown_university",
                university=university_slug,
            )
        raise INVALID_CREDENTIALS  # the reserved attempt stands as a failure

    outcome: Outcome | None = None
    async with transaction(university_id) as db:
        account = (
            await db.execute(select(realm.account).where(realm.account.login == login))
        ).scalar_one_or_none()
        valid = passwords.verify_password(account.password_hash if account else None, password)
        if account is None or not valid or not account.is_active:
            reason = (
                "unknown_login" if account is None else ("inactive" if valid else "wrong_password")
            )
            audit(
                db,
                realm,
                "login_failed",
                client,
                subject_id=account.id if account else None,
                actor_kind=realm.kind if account else None,
                reason=reason,
            )
        else:
            if passwords.needs_rehash(account.password_hash):
                account.password_hash = passwords.hash_password(password)
            outcome = _next_step(db, realm, account, university_id, client, device_name, "password")
            if outcome.status != "ok":
                audit(
                    db,
                    realm,
                    "login_challenge",
                    client,
                    subject_id=account.id,
                    status=outcome.status,
                )

    if outcome is None:
        raise INVALID_CREDENTIALS  # the reserved attempt stands as a failure
    await ratelimit.succeeded(clear=(account_key,), refund=(ip_key,))
    return outcome


# --- challenge steps ----------------------------------------------------------------


async def _load_for_challenge(db: AsyncSession, realm: Realm, claims: ChallengeClaims) -> Any:
    account = await db.get(realm.account, claims.subject, with_for_update=True)
    if (
        account is None
        or not account.is_active
        or account.password_hash is None
        or not secrets_equal(
            password_fingerprint(account.password_hash), claims.password_fingerprint
        )
    ):
        raise INVALID_TOKEN
    return account


async def complete_password_change(
    client: ClientInfo, challenge_token: str, new_password: str
) -> Outcome:
    claims = decode_challenge_token(challenge_token, "password_change")
    realm = realm_for(claims.kind)
    async with transaction(claims.university_id) as db:
        account = await _load_for_challenge(db, realm, claims)
        set_password(account, new_password)
        audit(db, realm, "password_changed", client, subject_id=account.id, initial=True)
        return _next_step(
            db, realm, account, claims.university_id, client, claims.device_name, "password_change"
        )


def set_password(account: Any, new_password: str) -> None:
    problem = passwords.password_problem(new_password, account.login)
    if problem:
        raise ApiError(422, problem, "Password does not meet the policy")
    if account.password_hash and passwords.verify_password(account.password_hash, new_password):
        raise ApiError(422, "password_reused", "Choose a password you have not used here")
    account.password_hash = passwords.hash_password(new_password)
    account.must_change_password = False
    account.password_changed_at = func.now()
    account.updated_at = func.now()


@dataclass
class Enrollment:
    secret: str
    otpauth_uri: str


async def start_totp_enrollment(client: ClientInfo, challenge_token: str) -> Enrollment:
    claims = decode_challenge_token(challenge_token, "totp_enrollment")
    realm = realm_for(claims.kind)
    async with transaction(claims.university_id) as db:
        account = await _load_for_challenge(db, realm, claims)
        if account.totp_enabled_at is not None:
            raise ApiError(409, "totp_already_enabled", "Two-factor authentication is already on")
        account.totp_secret = totp.new_secret()
        audit(db, realm, "totp_enrollment_started", client, subject_id=account.id)
        return Enrollment(
            account.totp_secret, totp.provisioning_uri(account.totp_secret, account.login)
        )


async def check_totp_allowed(realm: Realm, account_id: uuid.UUID) -> str:
    key = ratelimit.totp_key(realm.kind, str(account_id))
    await ratelimit.ensure_allowed((key, get_settings().totp_max_failures))
    return key


async def confirm_totp_enrollment(client: ClientInfo, challenge_token: str, code: str) -> Outcome:
    claims = decode_challenge_token(challenge_token, "totp_enrollment")
    realm = realm_for(claims.kind)
    key = await check_totp_allowed(realm, claims.subject)
    failed = False
    async with transaction(claims.university_id) as db:
        account = await _load_for_challenge(db, realm, claims)
        if account.totp_enabled_at is not None or account.totp_secret is None:
            raise INVALID_TOKEN
        counter = totp.accepted_counter(account.totp_secret, code, account.totp_last_counter)
        if counter is None:
            audit(db, realm, "totp_failed", client, subject_id=account.id, step="enrollment")
            failed = True
        else:
            codes, hashes = totp.new_recovery_codes()
            account.totp_enabled_at = func.now()
            account.totp_last_counter = counter
            account.recovery_code_hashes = hashes
            audit(db, realm, "totp_enabled", client, subject_id=account.id)
            outcome = _next_step(
                db, realm, account, claims.university_id, client, claims.device_name, "totp"
            )
            outcome.recovery_codes = codes
    if failed:
        raise INVALID_TOTP  # the reserved attempt stands as a failure
    await ratelimit.succeeded(clear=(key,))
    return outcome


async def verify_totp(
    client: ClientInfo, challenge_token: str, code: str | None, recovery_code: str | None
) -> Outcome:
    claims = decode_challenge_token(challenge_token, "totp")
    realm = realm_for(claims.kind)
    key = await check_totp_allowed(realm, claims.subject)
    outcome: Outcome | None = None
    async with transaction(claims.university_id) as db:
        account = await _load_for_challenge(db, realm, claims)
        if account.totp_enabled_at is None or account.totp_secret is None:
            raise INVALID_TOKEN
        method = "totp"
        ok = False
        if code:
            counter = totp.accepted_counter(account.totp_secret, code, account.totp_last_counter)
            if counter is not None:
                account.totp_last_counter = counter
                ok = True
        elif recovery_code:
            remaining = totp.consume_recovery_code(
                list(account.recovery_code_hashes), recovery_code
            )
            if remaining is not None:
                account.recovery_code_hashes = remaining
                method = "recovery_code"
                ok = True
                audit(
                    db,
                    realm,
                    "recovery_code_used",
                    client,
                    subject_id=account.id,
                    remaining=len(remaining),
                )
        if ok:
            outcome = _next_step(
                db, realm, account, claims.university_id, client, claims.device_name, method
            )
        else:
            audit(db, realm, "totp_failed", client, subject_id=account.id, step="sign_in")
    if outcome is None:
        raise INVALID_TOTP  # the reserved attempt stands as a failure
    await ratelimit.succeeded(clear=(key,))
    return outcome


# --- refresh --------------------------------------------------------------------------


async def refresh(client: ClientInfo, token: str) -> Tokens:
    parsed = parse_refresh_token(token)
    realm = USERS if parsed.university_id else PLATFORM
    settings = get_settings()
    result: Tokens | None = None
    async with transaction(parsed.university_id) as db:
        row = await db.get(realm.session, parsed.session_id, with_for_update=True)
        now = _now()
        if row is None or row.revoked_at is not None:
            raise INVALID_TOKEN
        presented = parsed.secret_hash
        if secrets_equal(row.previous_refresh_hash, presented):
            # A rotated-out token came back: someone holds a copy. Kill the session.
            row.revoked_at = now
            row.revoke_reason = "refresh_reuse"
            audit(
                db,
                realm,
                "refresh_reuse_detected",
                client,
                subject_id=getattr(row, realm.session_owner),
                session_id=str(row.id),
            )
        elif secrets_equal(row.refresh_hash, presented):
            account = await db.get(realm.account, getattr(row, realm.session_owner))
            if account is None or not account.is_active:
                raise INVALID_TOKEN
            if row.idle_expires_at <= now or row.absolute_expires_at <= now:
                raise INVALID_TOKEN
            new = new_refresh_token(parsed.university_id, row.id)
            row.previous_refresh_hash = row.refresh_hash
            row.refresh_hash = new.secret_hash
            row.last_used_at = now
            row.ip = client.ip
            row.idle_expires_at = min(
                now + timedelta(days=settings.refresh_idle_ttl_days), row.absolute_expires_at
            )
            access = issue_access_token(
                AccessClaims(realm.kind, account.id, row.id, parsed.university_id),
                realm.role_of(account),
            )
            result = Tokens(access, new.encode(), settings.access_token_ttl_seconds)
    if result is None:
        raise INVALID_TOKEN
    return result
