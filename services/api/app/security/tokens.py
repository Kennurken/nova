"""Access and challenge JWTs (HS256), opaque refresh tokens.

- Access token: short-lived JWT, `typ=access`. The API still checks the device session
  on every request, so sign-out and revocation take effect immediately.
- Challenge token: short-lived JWT, `typ=challenge`, for the steps between the password
  and a full session (forced password change, TOTP enrolment, TOTP code). It carries
  `pwd`, a fingerprint of the password hash, so it dies when the password changes.
- Refresh token: `<tenant>.<session id>.<secret>`, opaque to clients. Only the SHA-256 of
  the secret is stored. `<tenant>` is a university id or `p` for the platform.
"""

import hashlib
import hmac
import secrets
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any, Final, Literal

import jwt

from app.errors import ApiError
from app.settings import get_settings

ALGORITHM: Final = "HS256"
AUDIENCE: Final = "nova"
MIN_KEY_BYTES: Final = 32
PLATFORM_TENANT: Final = "p"

PrincipalKind = Literal["user", "platform"]
ChallengePurpose = Literal["password_change", "totp_enrollment", "totp"]


class SigningKeyMissingError(RuntimeError):
    pass


def signing_key() -> bytes:
    secret = get_settings().jwt_signing_key
    key = secret.get_secret_value().encode() if secret else b""
    if len(key) < MIN_KEY_BYTES:
        raise SigningKeyMissingError(f"JWT_SIGNING_KEY must be at least {MIN_KEY_BYTES} bytes")
    return key


def _now() -> datetime:
    return datetime.now(UTC)


def password_fingerprint(password_hash: str) -> str:
    """Short keyed digest of the password hash; changes whenever the password does."""
    return hmac.new(signing_key(), password_hash.encode(), hashlib.sha256).hexdigest()[:16]


@dataclass(frozen=True)
class AccessClaims:
    kind: PrincipalKind
    subject: uuid.UUID
    session_id: uuid.UUID
    university_id: uuid.UUID | None
    # When the token stops being accepted (`exp`): long-lived responses end by then.
    expires_at: datetime | None = field(default=None, compare=False)


@dataclass(frozen=True)
class ChallengeClaims:
    kind: PrincipalKind
    subject: uuid.UUID
    university_id: uuid.UUID | None
    purpose: ChallengePurpose
    password_fingerprint: str
    device_name: str | None = None


def _encode(claims: dict[str, Any], ttl: int) -> str:
    now = _now()
    payload = {
        **claims,
        "iss": get_settings().jwt_issuer,
        "aud": AUDIENCE,
        "iat": now,
        "nbf": now,
        "exp": now + timedelta(seconds=ttl),
        "jti": uuid.uuid4().hex,
    }
    return jwt.encode(payload, signing_key(), algorithm=ALGORITHM)


def _decode(token: str, typ: str) -> dict[str, Any]:
    try:
        payload: dict[str, Any] = jwt.decode(
            token,
            signing_key(),
            algorithms=[ALGORITHM],
            audience=AUDIENCE,
            issuer=get_settings().jwt_issuer,
            options={"require": ["exp", "iat", "sub", "typ", "kind"]},
        )
    except jwt.PyJWTError as exc:
        raise ApiError(401, "invalid_token", "Invalid or expired token") from exc
    if payload.get("typ") != typ or payload.get("kind") not in ("user", "platform"):
        raise ApiError(401, "invalid_token", "Invalid or expired token")
    return payload


def _uni(value: object) -> uuid.UUID | None:
    return uuid.UUID(str(value)) if value else None


def issue_access_token(claims: AccessClaims, role: str) -> str:
    return _encode(
        {
            "typ": "access",
            "kind": claims.kind,
            "sub": str(claims.subject),
            "sid": str(claims.session_id),
            "uni": str(claims.university_id) if claims.university_id else None,
            "role": role,  # informational for clients; the API reads the role from the DB
        },
        get_settings().access_token_ttl_seconds,
    )


def decode_access_token(token: str) -> AccessClaims:
    payload = _decode(token, "access")
    try:
        claims = AccessClaims(
            kind=payload["kind"],
            subject=uuid.UUID(payload["sub"]),
            session_id=uuid.UUID(payload["sid"]),
            university_id=_uni(payload.get("uni")),
            expires_at=datetime.fromtimestamp(int(payload["exp"]), UTC),
        )
    except (KeyError, ValueError, TypeError) as exc:
        raise ApiError(401, "invalid_token", "Invalid or expired token") from exc
    if (claims.kind == "user") != (claims.university_id is not None):
        raise ApiError(401, "invalid_token", "Invalid or expired token")
    return claims


def issue_challenge_token(claims: ChallengeClaims) -> str:
    return _encode(
        {
            "typ": "challenge",
            "kind": claims.kind,
            "sub": str(claims.subject),
            "uni": str(claims.university_id) if claims.university_id else None,
            "purpose": claims.purpose,
            "pwd": claims.password_fingerprint,
            "dev": claims.device_name,
        },
        get_settings().challenge_ttl_seconds,
    )


def decode_challenge_token(token: str, purpose: ChallengePurpose) -> ChallengeClaims:
    payload = _decode(token, "challenge")
    if payload.get("purpose") != purpose:
        raise ApiError(401, "invalid_token", "Invalid or expired token")
    try:
        claims = ChallengeClaims(
            kind=payload["kind"],
            subject=uuid.UUID(payload["sub"]),
            university_id=_uni(payload.get("uni")),
            purpose=purpose,
            password_fingerprint=str(payload["pwd"]),
            device_name=payload.get("dev"),
        )
    except (KeyError, ValueError, TypeError) as exc:
        raise ApiError(401, "invalid_token", "Invalid or expired token") from exc
    if (claims.kind == "user") != (claims.university_id is not None):
        raise ApiError(401, "invalid_token", "Invalid or expired token")
    return claims


def hash_secret(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


@dataclass(frozen=True)
class RefreshToken:
    university_id: uuid.UUID | None  # None: platform session
    session_id: uuid.UUID
    secret: str

    def encode(self) -> str:
        tenant = str(self.university_id) if self.university_id else PLATFORM_TENANT
        return f"{tenant}.{self.session_id}.{self.secret}"

    @property
    def secret_hash(self) -> str:
        return hash_secret(self.secret)


def new_refresh_token(university_id: uuid.UUID | None, session_id: uuid.UUID) -> RefreshToken:
    return RefreshToken(university_id, session_id, secrets.token_urlsafe(32))


def parse_refresh_token(value: str) -> RefreshToken:
    try:
        tenant, session, secret = value.split(".")
        university_id = None if tenant == PLATFORM_TENANT else uuid.UUID(tenant)
        session_id = uuid.UUID(session)
    except ValueError as exc:
        raise ApiError(401, "invalid_token", "Invalid or expired token") from exc
    if not 32 <= len(secret) <= 64:
        raise ApiError(401, "invalid_token", "Invalid or expired token")
    return RefreshToken(university_id, session_id, secret)


def secrets_equal(a: str | None, b: str) -> bool:
    return a is not None and hmac.compare_digest(a, b)
