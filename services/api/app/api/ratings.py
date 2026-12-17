"""Rating of a group and the best students of departments (DF6).

- `GET /ratings/groups/{group_id}?term_id=`: the group by the average of the term.
- `GET /ratings/departments?term_id=`: the best student of each department I work with.

Who sees a group's rating: the people who see its list (`visible_groups`); for anyone
else the group is a 404. What they see differs:

- the staff see every place, average and the "attention" mark;
- a student sees the podium and their own row. For every other classmate the answer says
  `hidden` and carries no place, no average and no mark: a grade is personal data, and
  "who is below 50" must not be readable from the answer.

How the rating is counted is in `app/ratings/rules.py`.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select

from app.api.students import NOT_FOUND, UnitRef
from app.auth.deps import Principal, TenantSession
from app.auth.models import User
from app.auth.permissions import STUDENTS, Permission, permit
from app.errors import ErrorBody
from app.profiles import photo as photos
from app.profiles.models import StudentProfile
from app.ratings.queries import department_best, group_scores
from app.ratings.rules import LOW_AVERAGE, MIN_GRADES, Placed, place
from app.structure.models import Department, GroupMember, StudyGroup, Term
from app.structure.scope import visible_groups

router = APIRouter(
    prefix="/ratings",
    tags=["ratings"],
    responses={401: {"model": ErrorBody}, 403: {"model": ErrorBody}, 404: {"model": ErrorBody}},
)

Reader = Annotated[Principal, Depends(permit(Permission.RATING_READ))]
Staff = Annotated[Principal, Depends(permit(Permission.DEPARTMENT_BEST_READ))]


class RatingEntry(BaseModel):
    student_id: uuid.UUID
    full_name: str | None
    # None: fewer than `min_grades` grades in the term, or `hidden`.
    place: int | None
    average: float | None
    podium: bool
    attention: bool
    # A classmate's result the caller may not see. Nothing else in the row tells it.
    hidden: bool
    photo: str | None  # data URL, podium only


class GroupRatingOut(BaseModel):
    group_id: uuid.UUID
    group_code: str
    term_id: uuid.UUID
    min_grades: int
    attention_below: int
    entries: list[RatingEntry]


class BestStudentOut(BaseModel):
    department: UnitRef
    student_id: uuid.UUID
    full_name: str | None
    group_code: str
    average: float
    photo: str | None


def _entry(placed: Placed, photo: bytes | None, *, shown: bool) -> RatingEntry:
    average = placed.average
    return RatingEntry(
        student_id=placed.score.student_id,
        full_name=placed.score.full_name,
        place=placed.place if shown else None,
        average=float(average) if shown and average is not None else None,
        podium=placed.podium,
        attention=shown and placed.attention,
        hidden=not shown,
        photo=photos.to_data_url(photo) if photo else None,
    )


async def _require_term(db: TenantSession, term_id: uuid.UUID) -> None:
    if await db.scalar(select(Term.id).where(Term.id == term_id)) is None:
        raise NOT_FOUND


@router.get("/groups/{group_id}", summary="A group by the average of a term")
async def group_rating(
    group_id: uuid.UUID, term_id: uuid.UUID, user: Reader, db: TenantSession
) -> GroupRatingOut:
    group = (
        await db.execute(
            select(StudyGroup.id, StudyGroup.code).where(
                StudyGroup.id == group_id, visible_groups(user)
            )
        )
    ).first()
    if group is None:
        raise NOT_FOUND
    await _require_term(db, term_id)

    rating = place(await group_scores(db, group_id, term_id))
    on_podium = [p.score.student_id for p in rating if p.podium]
    rows = await db.execute(
        select(StudentProfile.student_id, StudentProfile.photo).where(
            StudentProfile.student_id.in_(on_podium)
        )
    )
    photo_of = {row.student_id: row.photo for row in rows}

    classmate = user.role in STUDENTS

    def shown(placed: Placed) -> bool:
        return not classmate or placed.podium or placed.score.student_id == user.account_id

    # The order of hidden rows must not give their places away: they go last, by name.
    order = [p for p in rating if shown(p)] + sorted(
        (p for p in rating if not shown(p)), key=lambda p: p.score.full_name or ""
    )
    return GroupRatingOut(
        group_id=group.id,
        group_code=group.code,
        term_id=term_id,
        min_grades=MIN_GRADES,
        attention_below=LOW_AVERAGE,
        entries=[_entry(p, photo_of.get(p.score.student_id), shown=shown(p)) for p in order],
    )


@router.get("/departments", summary="The best student of each department I work with")
async def best_of_departments(
    term_id: uuid.UUID, user: Staff, db: TenantSession
) -> list[BestStudentOut]:
    await _require_term(db, term_id)
    best = department_best(user).subquery()
    rows = await db.execute(
        select(
            Department.code,
            Department.name,
            User.id,
            User.full_name,
            StudyGroup.code.label("group_code"),
            best.c.average,
            StudentProfile.photo,
        )
        .select_from(best)
        .join(Department, Department.id == best.c.department_id)
        .join(User, User.id == best.c.student_id)
        .join(GroupMember, GroupMember.student_id == User.id)
        .join(StudyGroup, StudyGroup.id == GroupMember.group_id)
        .outerjoin(StudentProfile, StudentProfile.student_id == User.id)
        .where(best.c.term_id == term_id)
        .order_by(Department.name, User.full_name, User.id)
    )
    return [
        BestStudentOut(
            department=UnitRef(code=r.code, name=r.name),
            student_id=r.id,
            full_name=r.full_name,
            group_code=r.group_code,
            average=float(r.average),
            photo=photos.to_data_url(r.photo) if r.photo else None,
        )
        for r in rows
    ]
