"""A student's profile (DF5): about, photo, contacts, projects.

- `GET /students/{student_id}/profile`: the profile as the caller may see it.
- `GET /students/me/profile`, `PUT /students/me/profile`: the caller's own, whole.
- `PUT /students/me/photo`, `DELETE /students/me/photo`.

Who sees a profile: the people who see the student in a group list (`visible_groups`):
classmates, the group's teachers and curator, the dean's office of the faculty, the
rectorate and the admin. Anyone else gets 404, like for a student that does not exist.
One exception (DF6): the best student of a department is named on the home page of the
staff who work with that department, so those people may open that profile too.

The profile also carries what the student wears from the shop (DF7, `cosmetics`): seen
by the same people. The balance and purchases stay in the student's own `/shop`.

A contact the student has not shown is never sent to anyone but the student, and the
answer does not say that it exists. Only the student changes the profile: the writing
endpoints take no id.
"""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Any, Final

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator
from sqlalchemy import func, literal, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.shop import CosmeticsOut, cosmetics_of
from app.api.students import NOT_FOUND, UnitRef
from app.auth.deps import Principal, TenantSession
from app.auth.models import User
from app.auth.permissions import STUDENTS, Permission, allowed, permit
from app.errors import ApiError, ErrorBody
from app.profiles import photo as photos
from app.profiles.contacts import CONTACT_MAX, SERVICES, Service, normalize, normalize_url
from app.profiles.models import ABOUT_MAX, PROJECTS_MAX, StudentProfile
from app.ratings.queries import is_department_best
from app.structure.courses import course_on
from app.structure.models import Department, Faculty, GroupMember, StudyGroup
from app.structure.scope import visible_groups

router = APIRouter(
    prefix="/students",
    tags=["profiles"],
    responses={401: {"model": ErrorBody}, 403: {"model": ErrorBody}, 404: {"model": ErrorBody}},
)

BAD_PHOTO = ApiError(
    422,
    "bad_photo",
    f"A JPEG up to {photos.MAX_SIDE} px a side and {photos.MAX_BYTES // 1000} KB is expected",
)

Reader = Annotated[Principal, Depends(permit(Permission.PROFILES_READ))]
Owner = Annotated[Principal, Depends(permit(Permission.PROFILE_EDIT))]

TITLE_MAX: Final = 80
PROJECT_ABOUT_MAX: Final = 300

# NUL cannot be stored in Postgres text: refuse it here instead of failing on the insert.
_NO_NUL: Final = r"^[^\x00]*$"


class ContactOut(BaseModel):
    value: str
    # Always true in somebody else's profile: a hidden contact is not sent at all.
    public: bool


class ContactsOut(BaseModel):
    github: ContactOut | None = None
    linkedin: ContactOut | None = None
    telegram: ContactOut | None = None
    whatsapp: ContactOut | None = None


class ProjectOut(BaseModel):
    title: str
    about: str
    url: str | None


class ProfileOut(BaseModel):
    student_id: uuid.UUID
    full_name: str | None
    # None: the student is not in a group yet.
    group_code: str | None
    course: int | None
    department: UnitRef | None
    faculty: UnitRef | None
    about: str
    photo: str | None  # data URL
    contacts: ContactsOut
    projects: list[ProjectOut]
    # What the student wears from the shop (DF7). The balance and purchases are not here.
    cosmetics: CosmeticsOut


class PhotoOut(BaseModel):
    photo: str


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ContactIn(_Strict):
    value: Annotated[str, StringConstraints(strip_whitespace=True, max_length=CONTACT_MAX)]
    public: bool = False


class ContactsIn(_Strict):
    github: ContactIn | None = None
    linkedin: ContactIn | None = None
    telegram: ContactIn | None = None
    whatsapp: ContactIn | None = None

    @field_validator("github", "linkedin", "telegram", "whatsapp")
    @classmethod
    def _handle(cls, contact: ContactIn | None, info: Any) -> ContactIn | None:
        if contact is None or contact.value == "":
            return None
        handle = normalize(info.field_name, contact.value)
        if handle is None:
            raise ValueError(f"not a {info.field_name} account")
        return ContactIn(value=handle, public=contact.public)


class ProjectIn(_Strict):
    title: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, min_length=1, max_length=TITLE_MAX, pattern=_NO_NUL
        ),
    ]
    about: Annotated[
        str,
        StringConstraints(strip_whitespace=True, max_length=PROJECT_ABOUT_MAX, pattern=_NO_NUL),
    ] = ""
    url: str | None = None

    @field_validator("url")
    @classmethod
    def _link(cls, url: str | None) -> str | None:
        if url is None or url.strip() == "":
            return None
        link = normalize_url(url)
        if link is None:
            raise ValueError("not a web address")
        return link


class ProfileIn(_Strict):
    about: Annotated[
        str, StringConstraints(strip_whitespace=True, max_length=ABOUT_MAX, pattern=_NO_NUL)
    ] = ""
    contacts: ContactsIn = ContactsIn()
    projects: Annotated[list[ProjectIn], Field(max_length=PROJECTS_MAX)] = []


class PhotoIn(_Strict):
    photo: Annotated[str, StringConstraints(max_length=photos.MAX_TEXT)]


def _contacts(profile: StudentProfile | None, *, own: bool) -> ContactsOut:
    shown: dict[Service, ContactOut] = {}
    for service in SERVICES:
        value = getattr(profile, service, None)
        public = bool(getattr(profile, f"{service}_public", False))
        if value is not None and (own or public):
            shown[service] = ContactOut(value=value, public=public)
    return ContactsOut(**shown)


async def _named_as_best(db: AsyncSession, user: Principal, student_id: uuid.UUID) -> bool:
    return allowed(user.role, Permission.DEPARTMENT_BEST_READ) and await is_department_best(
        db, user, student_id
    )


async def _read(
    db: AsyncSession, user: Principal, student_id: uuid.UUID, *, named: bool = False
) -> ProfileOut:
    """`named`: the caller may read this student whatever group they are in."""
    own = student_id == user.account_id
    row = (
        await db.execute(
            select(
                User.id,
                User.full_name,
                StudyGroup.code,
                StudyGroup.admission_year,
                Department.code.label("department_code"),
                Department.name.label("department_name"),
                Faculty.code.label("faculty_code"),
                Faculty.name.label("faculty_name"),
                StudentProfile,
            )
            .select_from(User)
            .outerjoin(GroupMember, GroupMember.student_id == User.id)
            .outerjoin(StudyGroup, StudyGroup.id == GroupMember.group_id)
            .outerjoin(Department, Department.id == StudyGroup.department_id)
            .outerjoin(Faculty, Faculty.id == Department.faculty_id)
            .outerjoin(StudentProfile, StudentProfile.student_id == User.id)
            .where(
                User.id == student_id,
                User.role.in_(STUDENTS),
                or_(User.id == user.account_id, visible_groups(user), literal(named)),
            )
        )
    ).first()
    if row is None:
        if not named and await _named_as_best(db, user, student_id):
            return await _read(db, user, student_id, named=True)
        raise NOT_FOUND
    profile: StudentProfile | None = row.StudentProfile
    grouped = row.code is not None
    return ProfileOut(
        student_id=row.id,
        full_name=row.full_name,
        group_code=row.code,
        course=course_on(row.admission_year, datetime.now(UTC).date()),
        department=UnitRef(code=row.department_code, name=row.department_name) if grouped else None,
        faculty=UnitRef(code=row.faculty_code, name=row.faculty_name) if grouped else None,
        about=profile.about if profile else "",
        photo=photos.to_data_url(profile.photo) if profile and profile.photo else None,
        contacts=_contacts(profile, own=own),
        projects=[ProjectOut(**p) for p in profile.projects] if profile else [],
        cosmetics=await cosmetics_of(db, row.id),
    )


async def _store(db: AsyncSession, student_id: uuid.UUID, values: dict[str, Any]) -> None:
    """Create or update the one row. Two first saves at once do not collide."""
    values = values | {"updated_at": func.now()}
    await db.execute(
        insert(StudentProfile)
        .values(student_id=student_id, **values)
        .on_conflict_do_update(constraint="uq_student_profiles_student", set_=values)
    )


@router.get("/me/profile", summary="My profile, with the contacts I keep hidden")
async def my_profile(user: Owner, db: TenantSession) -> ProfileOut:
    return await _read(db, user, user.account_id)


@router.put("/me/profile", summary="Replace my about, contacts and projects")
async def save_profile(body: ProfileIn, user: Owner, db: TenantSession) -> ProfileOut:
    values: dict[str, Any] = {
        "about": body.about,
        "projects": [project.model_dump() for project in body.projects],
    }
    for service in SERVICES:
        contact: ContactIn | None = getattr(body.contacts, service)
        values[service] = contact.value if contact else None
        values[f"{service}_public"] = contact.public if contact else False
    await _store(db, user.account_id, values)
    return await _read(db, user, user.account_id)


@router.put("/me/photo", summary="Set my photo (a small JPEG as a data URL)")
async def save_photo(body: PhotoIn, user: Owner, db: TenantSession) -> PhotoOut:
    photo = photos.from_data_url(body.photo)
    if photo is None:
        raise BAD_PHOTO
    await _store(db, user.account_id, {"photo": photo})
    return PhotoOut(photo=photos.to_data_url(photo))


@router.delete("/me/photo", status_code=204, summary="Remove my photo")
async def delete_photo(user: Owner, db: TenantSession) -> None:
    await _store(db, user.account_id, {"photo": None})


@router.get("/{student_id}/profile", summary="A student's profile, without hidden contacts")
async def get_profile(student_id: uuid.UUID, user: Reader, db: TenantSession) -> ProfileOut:
    return await _read(db, user, student_id)
