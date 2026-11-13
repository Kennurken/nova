"""Platform admin: the university registry and appointing university admins.

No endpoint here sets a tenant or reads a tenant table. Writes into a university go
through SECURITY DEFINER functions that return ids only.
"""

import re
import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError

from app.auth.deps import PlatformAdminPrincipal
from app.auth.realm import PLATFORM, ClientInfo, audit, transaction
from app.auth.service import normalize_login
from app.errors import ApiError, ErrorBody
from app.security import passwords

router = APIRouter(
    prefix="/platform",
    tags=["platform"],
    responses={401: {"model": ErrorBody}, 403: {"model": ErrorBody}},
)

SLUG = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$")
LOGIN = re.compile(r"^[a-z0-9][a-z0-9._-]{2,63}$")


class UniversityOut(BaseModel):
    id: uuid.UUID
    slug: str
    name: str
    created_at: datetime


@router.get("/universities", summary="University registry")
async def list_universities(admin: PlatformAdminPrincipal) -> list[UniversityOut]:
    async with transaction(None) as db:
        rows = await db.execute(
            text("SELECT id, slug, name, created_at FROM platform_list_universities()")
        )
        return [
            UniversityOut(id=r.id, slug=r.slug, name=r.name, created_at=r.created_at) for r in rows
        ]


class CreateUniversity(BaseModel):
    slug: Annotated[str, Field(min_length=1, max_length=63)]
    name: Annotated[str, Field(min_length=1, max_length=255)]


class Created(BaseModel):
    id: uuid.UUID


@router.post(
    "/universities",
    status_code=status.HTTP_201_CREATED,
    responses={409: {"model": ErrorBody}, 422: {"model": ErrorBody}},
)
async def create_university(
    body: CreateUniversity, admin: PlatformAdminPrincipal, request: Request
) -> Created:
    slug = body.slug.strip().lower()
    if not SLUG.match(slug):
        raise ApiError(422, "invalid_slug", "Slug may use a-z, 0-9 and dashes")
    try:
        async with transaction(None) as db:
            new_id = (
                await db.execute(select(func.platform_create_university(slug, body.name.strip())))
            ).scalar_one()
            audit(
                db,
                PLATFORM,
                "university_created",
                ClientInfo.of(request),
                actor_id=admin.account_id,
                actor_kind="platform",
                university_id=str(new_id),
                slug=slug,
            )
    except IntegrityError as exc:
        raise ApiError(409, "slug_taken", "This slug is already used") from exc
    return Created(id=uuid.UUID(str(new_id)))


class AppointAdmin(BaseModel):
    login: Annotated[str, Field(min_length=3, max_length=64)]


class AppointedAdmin(BaseModel):
    user_id: uuid.UUID
    temporary_password: str = Field(description="Shown once; must be changed at first sign-in")


@router.post(
    "/universities/{university_id}/admins",
    status_code=status.HTTP_201_CREATED,
    responses={404: {"model": ErrorBody}, 409: {"model": ErrorBody}, 422: {"model": ErrorBody}},
    summary="Appoint a university admin (write-only: returns the new id)",
)
async def appoint_admin(
    university_id: uuid.UUID,
    body: AppointAdmin,
    admin: PlatformAdminPrincipal,
    request: Request,
) -> AppointedAdmin:
    login = normalize_login(body.login)
    if not LOGIN.match(login):
        raise ApiError(422, "invalid_login", "Login may use a-z, 0-9, dot, dash, underscore")
    temporary = passwords.generate_temporary_password()
    try:
        async with transaction(None) as db:
            user_id = (
                await db.execute(
                    select(
                        func.platform_create_university_admin(
                            university_id,
                            login,
                            passwords.hash_password(temporary),
                            admin.account_id,
                        )
                    )
                )
            ).scalar_one()
            audit(
                db,
                PLATFORM,
                "university_admin_appointed",
                ClientInfo.of(request),
                actor_id=admin.account_id,
                actor_kind="platform",
                university_id=str(university_id),
                user_id=str(user_id),
            )
    except IntegrityError as exc:
        text = str(exc.orig)
        if "fk_users_university_id_universities" in text:
            raise ApiError(404, "not_found", "Not found") from exc
        raise ApiError(409, "login_taken", "This login is already used") from exc
    return AppointedAdmin(user_id=uuid.UUID(str(user_id)), temporary_password=temporary)
