"""Student search and card (DEMO-B4), a student's own place of study (DF4).

- `GET /students?q=` finds students by a part of the name or login.
- `GET /students/me` is the signed-in student's group, course, department, faculty and curator.
- `GET /students/{student_id}` is the student's card: name, login, group, curator.

Who may search: the roles with `students:search`, and only in the groups where they see logins in
the roster (`sees_roster_logins` in `app/structure/scope.py`): a curator in the groups
they curate, the dean's office in its faculty, the rectorate and the admin everywhere.
A student outside that scope answers 404, like one that does not exist. `/me` takes no
id at all, so it can only ever answer about the caller.
"""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Any, Final

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import Select, or_, select
from sqlalchemy.orm import aliased

from app.auth.deps import Principal, TenantSession
from app.auth.models import User
from app.auth.permissions import Permission, permit
from app.errors import ApiError, ErrorBody
from app.structure.courses import course_on
from app.structure.models import Department, Faculty, GroupMember, StudyGroup
from app.structure.scope import sees_roster_logins

router = APIRouter(
    prefix="/students",
    tags=["students"],
    responses={401: {"model": ErrorBody}, 403: {"model": ErrorBody}, 404: {"model": ErrorBody}},
)

NOT_FOUND = ApiError(404, "not_found", "Not found")
NO_GROUP = ApiError(404, "no_group", "The student is not in a group yet")
QUERY_MAX: Final = 100

Student = Annotated[Principal, Depends(permit(Permission.STUDY_PLACE_READ))]
Searcher = Annotated[Principal, Depends(permit(Permission.STUDENTS_SEARCH))]


class StudentOut(BaseModel):
    id: uuid.UUID
    full_name: str | None
    login: str
    group_id: uuid.UUID
    group_code: str


class StudentCard(StudentOut):
    curator_id: uuid.UUID | None
    curator_name: str | None


class UnitRef(BaseModel):
    """A department or a faculty."""

    code: str
    name: str


class StudyPlaceOut(BaseModel):
    group_id: uuid.UUID
    group_code: str
    # None: the university has not filled the group's year of admission.
    course: int | None
    department: UnitRef
    faculty: UnitRef
    curator_name: str | None


def _like(q: str) -> str:
    """`q` as a literal ILIKE substring: `%`, `_` and the escape itself match themselves."""
    escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


_COLUMNS: Final = (User.id, User.full_name, User.login, StudyGroup.id, StudyGroup.code)


def _scoped(user: Principal, *columns: Any) -> Select[Any]:
    """`columns` of students joined to their group, only in the groups `user` may search."""
    return (
        select(*columns)
        .select_from(User)
        .join(GroupMember, GroupMember.student_id == User.id)
        .join(StudyGroup, StudyGroup.id == GroupMember.group_id)
        .where(sees_roster_logins(user))
    )


@router.get("", summary="Students of my groups whose name or login contains q")
async def search_students(
    user: Searcher,
    db: TenantSession,
    q: Annotated[str | None, Query(max_length=QUERY_MAX)] = None,
    group_id: uuid.UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[StudentOut]:
    query = _scoped(user, *_COLUMNS)
    text = (q or "").strip()
    if text:
        pattern = _like(text)
        query = query.where(
            or_(
                User.full_name.ilike(pattern, escape="\\"),
                User.login.ilike(pattern, escape="\\"),
            )
        )
    if group_id is not None:
        query = query.where(StudyGroup.id == group_id)
    rows = await db.execute(query.order_by(User.full_name, User.login).limit(limit).offset(offset))
    return [
        StudentOut(id=r[0], full_name=r[1], login=r[2], group_id=r[3], group_code=r[4])
        for r in rows
    ]


@router.get("/me", summary="Where I study: group, course, department, faculty, curator")
async def my_study_place(user: Student, db: TenantSession) -> StudyPlaceOut:
    row = (
        await db.execute(
            select(
                StudyGroup.id,
                StudyGroup.code,
                StudyGroup.admission_year,
                Department.code.label("department_code"),
                Department.name.label("department_name"),
                Faculty.code.label("faculty_code"),
                Faculty.name.label("faculty_name"),
                User.full_name.label("curator_name"),
            )
            .select_from(GroupMember)
            .join(StudyGroup, StudyGroup.id == GroupMember.group_id)
            .join(Department, Department.id == StudyGroup.department_id)
            .join(Faculty, Faculty.id == Department.faculty_id)
            .outerjoin(User, User.id == StudyGroup.curator_id)
            .where(GroupMember.student_id == user.account_id)
        )
    ).first()
    if row is None:
        raise NO_GROUP
    return StudyPlaceOut(
        group_id=row.id,
        group_code=row.code,
        course=course_on(row.admission_year, datetime.now(UTC).date()),
        department=UnitRef(code=row.department_code, name=row.department_name),
        faculty=UnitRef(code=row.faculty_code, name=row.faculty_name),
        curator_name=row.curator_name,
    )


@router.get("/{student_id}", summary="A student's card")
async def get_student(student_id: uuid.UUID, user: Searcher, db: TenantSession) -> StudentCard:
    curator = aliased(User)
    row = (
        await db.execute(
            _scoped(user, *_COLUMNS, curator.id, curator.full_name)
            .outerjoin(curator, curator.id == StudyGroup.curator_id)
            .where(User.id == student_id)
        )
    ).first()
    if row is None:
        raise NOT_FOUND
    return StudentCard(
        id=row[0],
        full_name=row[1],
        login=row[2],
        group_id=row[3],
        group_code=row[4],
        curator_id=row[5],
        curator_name=row[6],
    )
