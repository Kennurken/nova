"""Public pilot request form (DEMO-B5; LND-071, LND-075, LND-080 in part).

`POST /public/pilot-requests` stores a university's request for a pilot. No account, no
token: the only guard is a limit per IP (Redis, `leads_max_per_ip` per
`leads_window_seconds`), counted for every request, valid or not, so the form cannot be
used to probe or flood. Past the limit: 429 with Retry-After. Without Redis: 503.

The answer is always the same `202 {"status": "received"}`: no id, no "already there".

Not here yet (backlog LND): e-mail confirmation (LND-075/076), Turnstile (LND-079), the
Cloudflare client IP (LND-080: behind a proxy every request would share its IP),
Idempotency-Key and merging repeats (LND-075), retention (LND-092).
"""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, ConfigDict, StringConstraints, field_validator
from sqlalchemy import insert

from app.auth.realm import ClientInfo, transaction
from app.errors import ErrorBody
from app.leads import models as m
from app.security import ratelimit
from app.settings import get_settings

router = APIRouter(
    prefix="/public",
    tags=["public"],
    responses={422: {"model": ErrorBody}, 429: {"model": ErrorBody}, 503: {"model": ErrorBody}},
)


def _text(max_length: int) -> StringConstraints:
    return StringConstraints(strip_whitespace=True, min_length=1, max_length=max_length)


def _optional(max_length: int) -> StringConstraints:
    return StringConstraints(strip_whitespace=True, max_length=max_length)


# A pragmatic check, not RFC 5322: one @, something on both sides, a dot in the domain,
# no spaces. The address is proven only by the confirmation e-mail (LND-076).
EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
PHONE_PATTERN = r"^\+?[0-9 ()\-]{5,31}$"


class PilotRequestIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    university_name: Annotated[str, _text(m.NAME_MAX)]
    city: Annotated[str, _text(m.CITY_MAX)]
    website: Annotated[str, _optional(m.URL_MAX)] | None = None
    contact_name: Annotated[str, _text(m.NAME_MAX)]
    contact_role: Literal["rectorate", "it", "dean_office", "curator", "other"]
    email: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, to_lower=True, max_length=m.EMAIL_MAX, pattern=EMAIL_PATTERN
        ),
    ]
    phone: (
        Annotated[
            str,
            StringConstraints(strip_whitespace=True, max_length=m.PHONE_MAX, pattern=PHONE_PATTERN),
        ]
        | None
    ) = None
    comment: Annotated[str, _optional(m.COMMENT_MAX)] | None = None
    language: Literal["kk", "ru", "en"]
    # The box must be ticked by the person (never pre-ticked, COMPLIANCE.md), and the
    # client says which version of the consent text it showed.
    consent: Literal[True]
    consent_version: Annotated[str, _text(m.CONSENT_VERSION_MAX)]

    @field_validator("website", "phone", "comment", mode="before")
    @classmethod
    def _blank_is_none(cls, value: object) -> object:
        # Optional form fields arrive as "" when left empty.
        return None if isinstance(value, str) and not value.strip() else value


class Received(BaseModel):
    status: Literal["received"] = "received"


async def _limit_per_ip(request: Request) -> None:
    """Count every request, valid or not: FastAPI runs this before it validates the body."""
    settings = get_settings()
    ip = ClientInfo.of(request).ip or "unknown"
    await ratelimit.hit(
        ratelimit.public_key("pilot", ip), settings.leads_max_per_ip, settings.leads_window_seconds
    )


@router.post(
    "/pilot-requests",
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(_limit_per_ip)],
    summary="A university asks for a pilot",
)
async def create_pilot_request(body: PilotRequestIn) -> Received:
    async with transaction(None) as db:
        # No RETURNING: the app role may insert but not select (migration 0006).
        await db.execute(
            insert(m.PilotRequest).values(
                id=uuid.uuid4(),
                university_name=body.university_name,
                city=body.city,
                website=body.website,
                contact_name=body.contact_name,
                contact_role=body.contact_role,
                email=body.email,
                phone=body.phone,
                comment=body.comment,
                language=body.language,
                consent_version=body.consent_version,
                consent_at=datetime.now(UTC),
            )
        )
    return Received()
