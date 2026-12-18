"""Peer help (DF12): a strong student marks that they helped a classmate who is behind.

Students and group leaders, their own marks only:

- `GET /help/suggestions`: for each subject where I am behind, up to three classmates
  strong in it, the best first.
- `POST /help` `{helped_id, subject_id, note?}`: mark that I helped; 201, pending.
- `GET /help/mine`: marks I gave and marks I received in the current term.
- `POST /help/{id}/confirm`, `POST /help/{id}/decline`: the helped person decides; a
  confirmation needs them to be behind in the subject (409 `helped_not_behind`).
- `DELETE /help/{id}`: the helper withdraws a pending mark; 204.

Staff:

- `GET /help/groups/{group_id}`: a group's marks in the current term, for those who see
  the group (`visible_groups`, as the rating and the signals); for anyone else a 404.
- `POST /help/{id}/revoke`: the curator of the group, a teacher of the subject in the
  group or the university admin takes a pending or confirmed mark back.

The rules are in `app/help/rules.py`. A mark belongs to the group of the helped student.
The current term is the latest one that has started by the university's local date.
Help reads grades and never writes them: the journal, the averages and the rating do not
move; a confirmed mark only adds shop points (`app/api/shop.py`).

The pair cooldown and the weekly limit are counted under a per-helper advisory lock, so
two parallel marks of one helper cannot both pass them (`app/help/models.py`).
"""

import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Annotated, cast

from fastapi import APIRouter, Depends, Response, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import ColumnElement, Select, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.api.students import NOT_FOUND
from app.auth.deps import FORBIDDEN, Principal, TenantSession
from app.auth.models import User
from app.auth.permissions import STUDENTS, Permission, permit
from app.bookings.rules import local_now
from app.errors import ApiError, ErrorBody
from app.grades.models import Grade
from app.help import rules
from app.help.models import PeerHelp
from app.ratings.queries import average_points
from app.structure.models import GroupMember, Lesson, StudyGroup, Subject, Term
from app.structure.scope import visible_groups

router = APIRouter(
    prefix="/help",
    tags=["help"],
    responses={401: {"model": ErrorBody}, 403: {"model": ErrorBody}, 404: {"model": ErrorBody}},
)

Student = Annotated[Principal, Depends(permit(Permission.HELP_USE))]
GroupReader = Annotated[Principal, Depends(permit(Permission.HELP_GROUP_READ))]
Revoker = Annotated[Principal, Depends(permit(Permission.HELP_REVOKE))]

NOT_PENDING = ApiError(409, "not_pending", "This mark is already decided")
_CLAIM_MESSAGES: dict[rules.ClaimProblem, str] = {
    "self_help": "You cannot mark help to yourself",
    "not_same_group": "You can mark help only to a classmate of your group",
    "helper_too_weak": f"Your average in this subject is below {rules.STRONG_FROM}",
}
NOT_BEHIND = ApiError(
    409,
    "helped_not_behind",
    f"Your average in this subject is not below {rules.BEHIND_BELOW}: decline this mark",
)
_LIMIT_MESSAGES: dict[rules.LimitProblem, str] = {
    "pair_cooldown": "You already marked help to this classmate in the last 7 days",
    "weekly_limit": f"At most {rules.WEEKLY_MARKS} marks of help a week",
}


def _now() -> datetime:
    return datetime.now(UTC)


class PersonOut(BaseModel):
    id: uuid.UUID
    full_name: str | None


class HelpOut(BaseModel):
    id: uuid.UUID
    helper: PersonOut
    helped: PersonOut
    subject_id: uuid.UUID
    subject_name: str
    note: str
    status: rules.Status
    created_at: datetime
    decided_at: datetime | None  # the last change of status; null while pending
    points: int  # shop points of the helper: only a confirmed mark gives them


class MineOut(BaseModel):
    given: list[HelpOut]  # newest first
    received: list[HelpOut]


class HelperOut(BaseModel):
    """A strong classmate. No average: classmates' grades stay hidden from students."""

    student_id: uuid.UUID
    full_name: str | None


class SuggestionOut(BaseModel):
    subject_id: uuid.UUID
    subject_name: str
    my_average: float
    helpers: list[HelperOut]  # best first; may be empty


class ClaimIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    helped_id: uuid.UUID
    subject_id: uuid.UUID
    note: str = Field(default="", max_length=rules.NOTE_MAX)


# --- queries ----------------------------------------------------------------------------

_Helper = aliased(User, name="helper")
_Helped = aliased(User, name="helped")


def _tenant(user: Principal) -> ColumnElement[bool]:
    """Explicit university filter on marks, on top of RLS."""
    return PeerHelp.university_id == user.university_id


def _marks() -> Select[PeerHelp, str | None, str | None, str]:
    return (
        select(PeerHelp, _Helper.full_name, _Helped.full_name, Subject.name)
        .join(_Helper, _Helper.id == PeerHelp.helper_id)
        .join(_Helped, _Helped.id == PeerHelp.helped_id)
        .join(Subject, Subject.id == PeerHelp.subject_id)
        .order_by(PeerHelp.created_at.desc(), PeerHelp.id)
    )


def _out(mark: PeerHelp, helper_name: str | None, helped_name: str | None, subject: str) -> HelpOut:
    return HelpOut(
        id=mark.id,
        helper=PersonOut(id=mark.helper_id, full_name=helper_name),
        helped=PersonOut(id=mark.helped_id, full_name=helped_name),
        subject_id=mark.subject_id,
        subject_name=subject,
        note=mark.note,
        status=cast(rules.Status, mark.status),
        created_at=mark.created_at,
        decided_at=mark.decided_at,
        points=rules.points(mark.status),
    )


async def _list(db: AsyncSession, *conditions: ColumnElement[bool]) -> list[HelpOut]:
    rows = await db.execute(_marks().where(*conditions))
    return [_out(*row) for row in rows.tuples()]


async def _one(db: AsyncSession, user: Principal, help_id: uuid.UUID) -> HelpOut:
    await db.flush()
    found = await _list(db, PeerHelp.id == help_id, _tenant(user))
    return found[0]


async def _current_term(db: AsyncSession) -> Term | None:
    """The latest term that has started by the local date: between two terms, the one
    that just ended (its averages are the latest)."""
    today = local_now(_now()).date()
    return (
        await db.execute(
            select(Term)
            .where(Term.starts_on <= today)
            .order_by(Term.starts_on.desc(), Term.code)
            .limit(1)
        )
    ).scalar_one_or_none()


async def _since_term(db: AsyncSession) -> list[ColumnElement[bool]]:
    """Condition on `PeerHelp`: made in the current term; none if there is no term yet."""
    term = await _current_term(db)
    return [] if term is None else [PeerHelp.created_at >= rules.term_start(term.starts_on)]


async def _group_of(db: AsyncSession, student_id: uuid.UUID) -> uuid.UUID | None:
    return await db.scalar(select(GroupMember.group_id).where(GroupMember.student_id == student_id))


async def _averages(
    db: AsyncSession, term_id: uuid.UUID, subject_id: uuid.UUID, students: list[uuid.UUID]
) -> dict[uuid.UUID, tuple[int, Decimal | None]]:
    """`student -> (grades, average)` of a subject in a term, as the rating counts."""
    rows = await db.execute(
        select(Grade.student_id, func.count(Grade.id), average_points())
        .where(
            Grade.term_id == term_id,
            Grade.subject_id == subject_id,
            Grade.student_id.in_(students),
        )
        .group_by(Grade.student_id)
    )
    return {student: (count, average) for student, count, average in rows.tuples()}


async def _lock_helper(db: AsyncSession, helper_id: uuid.UUID) -> None:
    """Serialize one helper's marks: the cooldown and the weekly limit are counted under
    the lock, so two parallel marks cannot both pass. Released with the transaction."""
    await db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"help:{helper_id}"},
    )


async def _count(db: AsyncSession, *conditions: ColumnElement[bool]) -> int:
    found = await db.scalar(
        select(func.count(PeerHelp.id)).where(PeerHelp.status.in_(rules.COUNTED), *conditions)
    )
    return int(found or 0)


# --- a student's own marks -----------------------------------------------------------


@router.get("/suggestions", summary="Who of my group could help me in the subjects I am behind")
async def suggestions(user: Student, db: TenantSession) -> list[SuggestionOut]:
    term = await _current_term(db)
    group = await _group_of(db, user.account_id)
    if term is None or group is None:
        return []
    mine = (
        await db.execute(
            select(Grade.subject_id, Subject.name, func.count(Grade.id), average_points())
            .join(Subject, Subject.id == Grade.subject_id)
            .where(Grade.student_id == user.account_id, Grade.term_id == term.id)
            .group_by(Grade.subject_id, Subject.name)
            .order_by(Subject.name, Grade.subject_id)
        )
    ).tuples()
    behind = [
        (subject_id, name, average)
        for subject_id, name, count, average in mine
        if rules.behind(average, count)
    ]
    if not behind:
        return []

    strong = average_points()
    rows = await db.execute(
        select(Grade.subject_id, User.id, User.full_name, strong)
        .join(User, User.id == Grade.student_id)
        .join(GroupMember, GroupMember.student_id == Grade.student_id)
        .where(
            GroupMember.group_id == group,
            Grade.term_id == term.id,
            Grade.subject_id.in_([subject_id for subject_id, _, _ in behind]),
            Grade.student_id != user.account_id,
            User.role.in_(STUDENTS),
            User.is_active.is_(True),
        )
        .group_by(Grade.subject_id, User.id, User.full_name)
        .having(strong >= rules.STRONG_FROM)
    )
    candidates: dict[uuid.UUID, list[rules.Candidate]] = {}
    for subject_id, student_id, full_name, average in rows.tuples():
        candidates.setdefault(subject_id, []).append(
            rules.Candidate(student_id, full_name, average)
        )
    return [
        SuggestionOut(
            subject_id=subject_id,
            subject_name=name,
            my_average=float(average),
            helpers=[
                HelperOut(student_id=c.student_id, full_name=c.full_name)
                for c in rules.pick_helpers(candidates.get(subject_id, []))
            ],
        )
        for subject_id, name, average in behind
        if average is not None
    ]


@router.post(
    "",
    status_code=status.HTTP_201_CREATED,
    responses={409: {"model": ErrorBody}, 422: {"model": ErrorBody}},
    summary="Mark that I helped a classmate in a subject",
)
async def claim(body: ClaimIn, user: Student, db: TenantSession) -> HelpOut:
    helped = await db.scalar(
        select(User.id).where(User.id == body.helped_id, User.university_id == user.university_id)
    )
    subject = await db.scalar(
        select(Subject.id).where(
            Subject.id == body.subject_id, Subject.university_id == user.university_id
        )
    )
    if helped is None or subject is None:
        raise NOT_FOUND

    term = await _current_term(db)
    helper_group = await _group_of(db, user.account_id)
    helped_group = await _group_of(db, body.helped_id)
    # Only the helper's own average: the helped one's is checked at confirmation, so an
    # answer here never tells the helper whether a classmate is behind.
    averages = (
        {} if term is None else await _averages(db, term.id, body.subject_id, [user.account_id])
    )
    _, helper_average = averages.get(user.account_id, (0, None))
    problem = rules.claim_problem(
        rules.Claim(
            helper_id=user.account_id,
            helped_id=body.helped_id,
            helper_group=helper_group,
            helped_group=helped_group,
            helper_average=helper_average,
        )
    )
    if problem is not None:
        raise ApiError(422, problem, _CLAIM_MESSAGES[problem])

    now = _now()
    await _lock_helper(db, user.account_id)
    limit = rules.limit_problem(
        pair_marks_in_cooldown=await _count(
            db,
            _tenant(user),
            PeerHelp.helper_id == user.account_id,
            PeerHelp.helped_id == body.helped_id,
            PeerHelp.created_at > rules.cooldown_since(now),
        ),
        helper_marks_this_week=await _count(
            db,
            _tenant(user),
            PeerHelp.helper_id == user.account_id,
            PeerHelp.created_at >= rules.week_start(now),
        ),
    )
    if limit is not None:
        raise ApiError(409, limit, _LIMIT_MESSAGES[limit])

    mark = PeerHelp(
        helper_id=user.account_id,
        helped_id=body.helped_id,
        subject_id=body.subject_id,
        note=body.note.strip(),
        status="pending",
        created_at=now,
    )
    db.add(mark)
    await db.flush()  # the id comes from the database
    return await _one(db, user, mark.id)


@router.get("/mine", summary="Marks of help I gave and received in the current term")
async def mine(user: Student, db: TenantSession) -> MineOut:
    since = await _since_term(db)
    return MineOut(
        given=await _list(db, _tenant(user), PeerHelp.helper_id == user.account_id, *since),
        received=await _list(db, _tenant(user), PeerHelp.helped_id == user.account_id, *since),
    )


async def _decide(
    db: AsyncSession, user: Principal, help_id: uuid.UUID, to: rules.Status
) -> HelpOut:
    mark = (
        await db.execute(
            select(PeerHelp)
            .where(PeerHelp.id == help_id, PeerHelp.helped_id == user.account_id, _tenant(user))
            .with_for_update()
        )
    ).scalar_one_or_none()
    if mark is None:
        raise NOT_FOUND
    if not rules.decidable(mark.status):
        raise NOT_PENDING
    if to == "confirmed":
        term = await _current_term(db)
        averages = (
            {} if term is None else await _averages(db, term.id, mark.subject_id, [mark.helped_id])
        )
        grades, average = averages.get(mark.helped_id, (0, None))
        if not rules.confirmable(average, grades):
            raise NOT_BEHIND
    mark.status = to
    mark.decided_at = _now()
    return await _one(db, user, mark.id)


@router.post(
    "/{help_id}/confirm",
    responses={409: {"model": ErrorBody}},
    summary="Confirm that a classmate helped me",
)
async def confirm(help_id: uuid.UUID, user: Student, db: TenantSession) -> HelpOut:
    return await _decide(db, user, help_id, "confirmed")


@router.post(
    "/{help_id}/decline",
    responses={409: {"model": ErrorBody}},
    summary="Decline a mark of help to me",
)
async def decline(help_id: uuid.UUID, user: Student, db: TenantSession) -> HelpOut:
    return await _decide(db, user, help_id, "declined")


@router.delete(
    "/{help_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    responses={409: {"model": ErrorBody}},
    summary="Withdraw my pending mark of help",
)
async def withdraw(help_id: uuid.UUID, user: Student, db: TenantSession) -> Response:
    mark = (
        await db.execute(
            select(PeerHelp)
            .where(PeerHelp.id == help_id, PeerHelp.helper_id == user.account_id, _tenant(user))
            .with_for_update()
        )
    ).scalar_one_or_none()
    if mark is None:
        raise NOT_FOUND
    if not rules.decidable(mark.status):
        raise NOT_PENDING
    await db.delete(mark)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- staff ------------------------------------------------------------------------------


@router.get("/groups/{group_id}", summary="A group's marks of help in the current term")
async def group_marks(group_id: uuid.UUID, user: GroupReader, db: TenantSession) -> list[HelpOut]:
    group = await db.scalar(
        select(StudyGroup.id).where(StudyGroup.id == group_id, visible_groups(user))
    )
    if group is None:
        raise NOT_FOUND
    members = select(GroupMember.student_id).where(GroupMember.group_id == group_id)
    return await _list(db, _tenant(user), PeerHelp.helped_id.in_(members), *await _since_term(db))


@router.post(
    "/{help_id}/revoke",
    responses={409: {"model": ErrorBody}},
    summary="Take a mark of help back: it gives no points",
)
async def revoke(help_id: uuid.UUID, user: Revoker, db: TenantSession) -> HelpOut:
    row = (
        await db.execute(
            select(PeerHelp, StudyGroup.id, StudyGroup.curator_id)
            .join(GroupMember, GroupMember.student_id == PeerHelp.helped_id)
            .join(StudyGroup, StudyGroup.id == GroupMember.group_id)
            .where(PeerHelp.id == help_id, _tenant(user), visible_groups(user))
            .with_for_update(of=PeerHelp)
        )
    ).first()
    if row is None:
        raise NOT_FOUND
    mark, group_id, curator_id = row.tuple()
    teaches_subject = await db.scalar(
        select(Lesson.id)
        .where(
            Lesson.teacher_id == user.account_id,
            Lesson.group_id == group_id,
            Lesson.subject_id == mark.subject_id,
        )
        .limit(1)
    )
    if not (
        user.role == "university_admin"
        or curator_id == user.account_id
        or teaches_subject is not None
    ):
        raise FORBIDDEN
    if not rules.revocable(mark.status):
        raise ApiError(409, "not_revocable", "This mark is already declined or revoked")
    mark.status = "revoked"
    mark.revoked_by = user.account_id
    mark.decided_at = _now()
    return await _one(db, user, mark.id)
