"""Rating of a group and the best students of departments (DF6).

- `GET /ratings/groups/{group_id}?term_id=`: the group by the average of the term.
- `GET /ratings/departments?term_id=`: the best student of each department I work with.
- `GET /ratings/groups/{group_id}/signals?term_id=` (DF9): whose average fell, for the
  staff only (`app/ratings/signals.py`).

Who sees a group's rating: the people who see its list (`visible_groups`); for anyone
else the group is a 404. What they see differs:

- the staff see every place, average and the "attention" mark;
- a student sees the podium and their own row. For every other classmate the answer says
  `hidden` and carries no place, no average and no mark: a grade is personal data, and
  "who is below 50" must not be readable from the answer.

Every row carries the name, the photo and the worn shop frame and theme, `hidden` ones
too: the same people already see them in the student's profile. Photos have a budget,
`PHOTO_BUDGET_BYTES` per answer: the podium and the caller's own row always get theirs,
the other rows get theirs in the answer's order while the budget lasts, and past it the
web app shows initials.

How the rating is counted is in `app/ratings/rules.py`.
"""

import uuid
from collections.abc import Iterable, Mapping
from typing import Annotated, Final

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select

from app.api.students import NOT_FOUND, UnitRef
from app.auth.deps import Principal, TenantSession
from app.auth.models import User
from app.auth.permissions import STUDENTS, Permission, permit
from app.errors import ErrorBody
from app.grades.models import CLASS, Grade
from app.profiles import photo as photos
from app.profiles.models import StudentProfile
from app.ratings import signals as signal_rules
from app.ratings.queries import department_best, group_scores
from app.ratings.rules import LOW_AVERAGE, MIN_GRADES, Placed, place
from app.shop import rules as shop_rules
from app.shop.models import ShopEquipped
from app.structure.models import Department, GroupMember, StudyGroup, Term
from app.structure.scope import visible_groups

router = APIRouter(
    prefix="/ratings",
    tags=["ratings"],
    responses={401: {"model": ErrorBody}, 403: {"model": ErrorBody}, 404: {"model": ErrorBody}},
)

Reader = Annotated[Principal, Depends(permit(Permission.RATING_READ))]
Staff = Annotated[Principal, Depends(permit(Permission.DEPARTMENT_BEST_READ))]
SignalReader = Annotated[Principal, Depends(permit(Permission.GRADE_SIGNALS_READ))]

# Raw JPEG bytes, before base64, of the photos one answer carries for rows other than
# the podium and the caller's own.
PHOTO_BUDGET_BYTES: Final = 500_000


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
    # Data URL. None without a photo, or past the photo budget (not for podium or own row).
    photo: str | None
    frame: str | None  # item id of the shop frame worn, None if none
    theme: str | None  # item id of the shop theme worn, None if none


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


class SignalEntry(BaseModel):
    student_id: uuid.UUID
    full_name: str | None
    recent: float  # average of the class grades of the recent window
    before: float  # average of the class grades before it
    drop: float


class GroupSignalsOut(BaseModel):
    group_id: uuid.UUID
    group_code: str
    term_id: uuid.UUID
    recent_days: int
    min_grades: int  # on each side of the window
    drop_at_least: int
    entries: list[SignalEntry]  # biggest drop first


def photos_within_budget(
    order: Iterable[uuid.UUID],
    photo_of: Mapping[uuid.UUID, bytes | None],
    always: set[uuid.UUID],
    budget: int,
) -> dict[uuid.UUID, bytes]:
    """The photos one answer carries. `always` get theirs; the others in `order` while
    their bytes together stay within `budget`. A photo too big is skipped and a smaller
    one after it may still fit."""
    chosen: dict[uuid.UUID, bytes] = {}
    spent = 0
    for student_id in order:
        photo = photo_of.get(student_id)
        if not photo:
            continue
        if student_id in always:
            chosen[student_id] = photo
        elif spent + len(photo) <= budget:
            chosen[student_id] = photo
            spent += len(photo)
    return chosen


def _entry(
    placed: Placed, photo: bytes | None, frame: str | None, theme: str | None, *, shown: bool
) -> RatingEntry:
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
        frame=frame,
        theme=theme,
    )


async def require_term(db: TenantSession, term_id: uuid.UUID) -> None:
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
    await require_term(db, term_id)

    rating = place(await group_scores(db, group_id, term_id))
    members = [p.score.student_id for p in rating]
    rows = await db.execute(
        select(StudentProfile.student_id, StudentProfile.photo).where(
            StudentProfile.student_id.in_(members)
        )
    )
    photo_of = {row.student_id: row.photo for row in rows}
    worn = await db.execute(
        select(ShopEquipped.student_id, ShopEquipped.kind, ShopEquipped.item_id).where(
            ShopEquipped.kind.in_(("frame", "theme")), ShopEquipped.student_id.in_(members)
        )
    )
    # Items no longer in the catalog are not shown, as in the profile.
    frame_of: dict[uuid.UUID, str] = {}
    theme_of: dict[uuid.UUID, str] = {}
    for row in worn:
        if shop_rules.item(row.item_id):
            (frame_of if row.kind == "frame" else theme_of)[row.student_id] = row.item_id

    classmate = user.role in STUDENTS

    def shown(placed: Placed) -> bool:
        return not classmate or placed.podium or placed.score.student_id == user.account_id

    # The order of hidden rows must not give their places away: they go last, by name.
    order = [p for p in rating if shown(p)] + sorted(
        (p for p in rating if not shown(p)), key=lambda p: p.score.full_name or ""
    )
    always = {p.score.student_id for p in rating if p.podium} | {user.account_id}
    photo_sent = photos_within_budget(
        (p.score.student_id for p in order), photo_of, always, PHOTO_BUDGET_BYTES
    )
    return GroupRatingOut(
        group_id=group.id,
        group_code=group.code,
        term_id=term_id,
        min_grades=MIN_GRADES,
        attention_below=LOW_AVERAGE,
        entries=[
            _entry(
                p,
                photo_sent.get(p.score.student_id),
                frame_of.get(p.score.student_id),
                theme_of.get(p.score.student_id),
                shown=shown(p),
            )
            for p in order
        ],
    )


@router.get("/departments", summary="The best student of each department I work with")
async def best_of_departments(
    term_id: uuid.UUID, user: Staff, db: TenantSession
) -> list[BestStudentOut]:
    await require_term(db, term_id)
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


@router.get("/groups/{group_id}/signals", summary="Whose average fell lately (DF9)")
async def group_signals(
    group_id: uuid.UUID, term_id: uuid.UUID, user: SignalReader, db: TenantSession
) -> GroupSignalsOut:
    group = (
        await db.execute(
            select(StudyGroup.id, StudyGroup.code).where(
                StudyGroup.id == group_id, visible_groups(user)
            )
        )
    ).first()
    if group is None:
        raise NOT_FOUND
    await require_term(db, term_id)

    students = (
        await db.execute(
            select(User.id, User.full_name)
            .join(GroupMember, GroupMember.student_id == User.id)
            .where(GroupMember.group_id == group_id)
        )
    ).all()
    grades = (
        await db.execute(
            select(Grade.student_id, Grade.held_on, Grade.points).where(
                Grade.group_id == group_id,
                Grade.term_id == term_id,
                Grade.kind == CLASS,
                Grade.held_on.is_not(None),
            )
        )
    ).all()
    found = signal_rules.signals(
        ((s.id, s.full_name) for s in students),
        ((g.student_id, g.held_on, g.points) for g in grades),
    )
    return GroupSignalsOut(
        group_id=group.id,
        group_code=group.code,
        term_id=term_id,
        recent_days=signal_rules.RECENT_DAYS,
        min_grades=signal_rules.ENOUGH,
        drop_at_least=signal_rules.DROP_POINTS,
        entries=[
            SignalEntry(
                student_id=f.student_id,
                full_name=f.full_name,
                recent=float(f.change.recent),
                before=float(f.change.before),
                drop=float(f.change.drop),
            )
            for f in found
        ],
    )
