"""Sign-in, tokens, device sessions, own password and recovery codes."""

import uuid
from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Request, Response, status
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import func, select, update

from app.auth import service
from app.auth.deps import CurrentPrincipal
from app.auth.models import User
from app.auth.realm import ClientInfo, audit, realm_for, transaction
from app.db.models import University
from app.errors import ApiError, ErrorBody
from app.security import passwords, ratelimit, totp

router = APIRouter(prefix="/auth", tags=["auth"])

_ERRORS: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorBody},
    422: {"model": ErrorBody},
    429: {"model": ErrorBody},
    503: {"model": ErrorBody},
}

Login = Annotated[str, Field(min_length=1, max_length=128)]
Password = Annotated[str, Field(min_length=1, max_length=passwords.MAX_LENGTH * 4)]
Slug = Annotated[str, Field(min_length=1, max_length=63, pattern=r"^[A-Za-z0-9-]+$")]
DeviceName = Annotated[str | None, Field(default=None, max_length=100)]
ChallengeToken = Annotated[str, Field(min_length=1, max_length=4096)]


class LoginRequest(BaseModel):
    university: Slug
    login: Login
    password: Password
    device_name: DeviceName = None


class PlatformLoginRequest(BaseModel):
    login: Login
    password: Password
    device_name: DeviceName = None


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: Literal["bearer"] = "bearer"  # noqa: S105  # OAuth token type, not a secret
    expires_in: int


class LoginResponse(BaseModel):
    status: service.Status
    challenge_token: str | None = None
    tokens: TokenPair | None = None
    recovery_codes: list[str] | None = Field(
        default=None, description="Shown once after TOTP enrolment; store them offline"
    )


def _response(outcome: service.Outcome) -> LoginResponse:
    tokens = None
    if outcome.tokens:
        tokens = TokenPair(
            access_token=outcome.tokens.access_token,
            refresh_token=outcome.tokens.refresh_token,
            expires_in=outcome.tokens.expires_in,
        )
    return LoginResponse(
        status=outcome.status,
        challenge_token=outcome.challenge_token,
        tokens=tokens,
        recovery_codes=outcome.recovery_codes,
    )


@router.post("/login", responses=_ERRORS, summary="Sign in to a university")
async def login(body: LoginRequest, request: Request) -> LoginResponse:
    outcome = await service.sign_in(
        ClientInfo.of(request), body.university, body.login, body.password, body.device_name
    )
    return _response(outcome)


@router.post("/platform/login", responses=_ERRORS, summary="Sign in as the platform admin")
async def platform_login(body: PlatformLoginRequest, request: Request) -> LoginResponse:
    outcome = await service.sign_in(
        ClientInfo.of(request), None, body.login, body.password, body.device_name
    )
    return _response(outcome)


class InitialPasswordRequest(BaseModel):
    challenge_token: ChallengeToken
    new_password: Password


@router.post("/password/initial", responses=_ERRORS, summary="Replace a temporary password")
async def initial_password(body: InitialPasswordRequest, request: Request) -> LoginResponse:
    outcome = await service.complete_password_change(
        ClientInfo.of(request), body.challenge_token, body.new_password
    )
    return _response(outcome)


class ChallengeRequest(BaseModel):
    challenge_token: ChallengeToken


class EnrollmentResponse(BaseModel):
    secret: str
    otpauth_uri: str


@router.post("/totp/enroll", responses=_ERRORS, summary="Start TOTP enrolment")
async def totp_enroll(body: ChallengeRequest, request: Request) -> EnrollmentResponse:
    enrollment = await service.start_totp_enrollment(ClientInfo.of(request), body.challenge_token)
    return EnrollmentResponse(secret=enrollment.secret, otpauth_uri=enrollment.otpauth_uri)


class TotpCodeRequest(BaseModel):
    challenge_token: ChallengeToken
    code: Annotated[str, Field(min_length=6, max_length=8)]


@router.post("/totp/enroll/confirm", responses=_ERRORS, summary="Finish TOTP enrolment")
async def totp_enroll_confirm(body: TotpCodeRequest, request: Request) -> LoginResponse:
    outcome = await service.confirm_totp_enrollment(
        ClientInfo.of(request), body.challenge_token, body.code
    )
    return _response(outcome)


class TotpLoginRequest(BaseModel):
    challenge_token: ChallengeToken
    code: Annotated[str | None, Field(default=None, min_length=6, max_length=8)] = None
    recovery_code: Annotated[str | None, Field(default=None, min_length=10, max_length=16)] = None

    @model_validator(mode="after")
    def _one_factor(self) -> "TotpLoginRequest":
        if (self.code is None) == (self.recovery_code is None):
            raise ValueError("send exactly one of code or recovery_code")
        return self


@router.post("/login/totp", responses=_ERRORS, summary="Second factor")
async def login_totp(body: TotpLoginRequest, request: Request) -> LoginResponse:
    outcome = await service.verify_totp(
        ClientInfo.of(request), body.challenge_token, body.code, body.recovery_code
    )
    return _response(outcome)


class RefreshRequest(BaseModel):
    refresh_token: Annotated[str, Field(min_length=1, max_length=200)]


@router.post("/refresh", responses=_ERRORS, summary="Rotate the refresh token")
async def refresh(body: RefreshRequest, request: Request) -> TokenPair:
    tokens = await service.refresh(ClientInfo.of(request), body.refresh_token)
    return TokenPair(
        access_token=tokens.access_token,
        refresh_token=tokens.refresh_token,
        expires_in=tokens.expires_in,
    )


class UniversityRef(BaseModel):
    id: uuid.UUID
    slug: str
    name: str


class Me(BaseModel):
    id: uuid.UUID
    kind: Literal["user", "platform"]
    login: str
    # From the structure import; NULL for accounts issued by hand and for platform admins.
    full_name: str | None
    role: str
    university_id: uuid.UUID | None
    university: UniversityRef | None
    session_id: uuid.UUID


@router.get("/me", responses={401: {"model": ErrorBody}})
async def me(principal: CurrentPrincipal) -> Me:
    full_name: str | None = None
    university: UniversityRef | None = None
    if not principal.is_platform and principal.university_id is not None:
        async with transaction(principal.university_id) as db:
            full_name = (
                await db.execute(select(User.full_name).where(User.id == principal.account_id))
            ).scalar_one_or_none()
            row = (
                await db.execute(
                    select(University.id, University.slug, University.name).where(
                        University.id == principal.university_id
                    )
                )
            ).one_or_none()
            if row is not None:
                university = UniversityRef(id=row.id, slug=row.slug, name=row.name)
    return Me(
        id=principal.account_id,
        kind=principal.kind,
        login=principal.login,
        full_name=full_name,
        role=principal.role,
        university_id=principal.university_id,
        university=university,
        session_id=principal.session_id,
    )


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, summary="Sign out this device")
async def logout(principal: CurrentPrincipal, request: Request) -> Response:
    realm = realm_for(principal.kind)
    async with transaction(principal.university_id) as db:
        await db.execute(
            update(realm.session)
            .where(realm.session.id == principal.session_id, realm.session.revoked_at.is_(None))
            .values(revoked_at=func.now(), revoke_reason="logout")
        )
        audit(
            db,
            realm,
            "session_revoked",
            ClientInfo.of(request),
            subject_id=principal.account_id,
            session_id=str(principal.session_id),
            reason="logout",
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


class DeviceSession(BaseModel):
    id: uuid.UUID
    device_name: str | None
    user_agent: str | None
    ip: str | None
    created_at: datetime
    last_used_at: datetime
    current: bool


@router.get("/sessions", summary="My active device sessions")
async def list_sessions(principal: CurrentPrincipal) -> list[DeviceSession]:
    realm = realm_for(principal.kind)
    async with transaction(principal.university_id) as db:
        rows = (
            await db.execute(
                select(realm.session)
                .where(
                    realm.owner_column() == principal.account_id,
                    realm.session.revoked_at.is_(None),
                    realm.session.idle_expires_at > func.now(),
                )
                .order_by(realm.session.last_used_at.desc())
            )
        ).scalars()
        return [
            DeviceSession(
                id=r.id,
                device_name=r.device_name,
                user_agent=r.user_agent,
                ip=r.ip,
                created_at=r.created_at,
                last_used_at=r.last_used_at,
                current=r.id == principal.session_id,
            )
            for r in rows
        ]


@router.delete(
    "/sessions/{session_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={404: {"model": ErrorBody}},
    summary="Revoke one of my device sessions",
)
async def revoke_session(
    session_id: uuid.UUID, principal: CurrentPrincipal, request: Request
) -> Response:
    realm = realm_for(principal.kind)
    async with transaction(principal.university_id) as db:
        result = await db.execute(
            update(realm.session)
            .where(
                realm.session.id == session_id,
                realm.owner_column() == principal.account_id,
                realm.session.revoked_at.is_(None),
            )
            .values(revoked_at=func.now(), revoke_reason="revoked_by_user")
        )
        if not getattr(result, "rowcount", 0):
            raise ApiError(404, "not_found", "Not found")
        audit(
            db,
            realm,
            "session_revoked",
            ClientInfo.of(request),
            subject_id=principal.account_id,
            session_id=str(session_id),
            reason="revoked_by_user",
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


class ChangePasswordRequest(BaseModel):
    current_password: Password
    new_password: Password


@router.post(
    "/password",
    status_code=status.HTTP_204_NO_CONTENT,
    responses=_ERRORS,
    summary="Change my password; signs out my other devices",
)
async def change_password(
    body: ChangePasswordRequest, principal: CurrentPrincipal, request: Request
) -> Response:
    realm = realm_for(principal.kind)
    client = ClientInfo.of(request)
    wrong = False
    async with transaction(principal.university_id) as db:
        account = await db.get(realm.account, principal.account_id, with_for_update=True)
        if account is None:
            raise ApiError(401, "session_expired", "Session expired, sign in again")
        if not passwords.verify_password(account.password_hash, body.current_password):
            audit(db, realm, "password_change_failed", client, subject_id=account.id)
            wrong = True
        else:
            service.set_password(account, body.new_password)
            revoked = await service.revoke_sessions(
                db, realm, account.id, "password_changed", except_session=principal.session_id
            )
            audit(db, realm, "password_changed", client, subject_id=account.id, revoked=revoked)
    if wrong:
        raise ApiError(401, "invalid_credentials", "Invalid login or password")
    return Response(status_code=status.HTTP_204_NO_CONTENT)


class RecoveryCodesRequest(BaseModel):
    code: Annotated[str, Field(min_length=6, max_length=8)]


class RecoveryCodesResponse(BaseModel):
    recovery_codes: list[str]


@router.post(
    "/totp/recovery-codes",
    responses=_ERRORS,
    summary="Replace my recovery codes (needs a current TOTP code)",
)
async def regenerate_recovery_codes(
    body: RecoveryCodesRequest, principal: CurrentPrincipal, request: Request
) -> RecoveryCodesResponse:
    realm = realm_for(principal.kind)
    client = ClientInfo.of(request)
    key = await service.check_totp_allowed(realm, principal.account_id)
    codes: list[str] | None = None
    async with transaction(principal.university_id) as db:
        account = await db.get(realm.account, principal.account_id, with_for_update=True)
        if account is None or account.totp_secret is None or account.totp_enabled_at is None:
            raise ApiError(409, "totp_not_enabled", "Two-factor authentication is off")
        counter = totp.accepted_counter(account.totp_secret, body.code, account.totp_last_counter)
        if counter is None:
            audit(db, realm, "totp_failed", client, subject_id=account.id, step="recovery_codes")
        else:
            codes, hashes = totp.new_recovery_codes()
            account.totp_last_counter = counter
            account.recovery_code_hashes = hashes
            audit(db, realm, "recovery_codes_regenerated", client, subject_id=account.id)
    if codes is None:
        raise service.INVALID_TOTP  # the reserved attempt stands as a failure
    await ratelimit.succeeded(clear=(key,))
    return RecoveryCodesResponse(recovery_codes=codes)
