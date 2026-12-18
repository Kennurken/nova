"""Grades (B3) with the hash-chained audit log (AS3).

- `GET /grades` lists grades in the caller's scope (`app/grades/scope.py`).
- `PUT /grades/{student_id}/lessons/{lesson_id}` sets a class grade for a date.
- `PUT /grades/{student_id}/subjects/{subject_id}/{kind}` sets a midterm or the exam.
- `GET /grades/{grade_id}/history` is the audit trail of one grade.
- `GET /grades/chain` walks the whole chain of the university.
- `POST /grades/chain/drill` forges a copy of the chain and shows what catches it (DF11).
- `GET /grades/anomalies` highlights mass corrections of grades (DF11).
- `GET /grades/live` streams a student's new grades as server-sent events (DF15).

Every write takes the university's chain lock first, then changes `grades` and appends
the event in the same transaction: there is no code path that changes a grade without
an event, and the database refuses to commit one (trigger in migration 0005).
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any, Literal

import anyio.to_thread
from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import Row, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import Principal, TenantSession, session_still_valid
from app.auth.models import User
from app.auth.permissions import Permission, allowed, permit
from app.auth.realm import ClientInfo
from app.errors import ApiError, ErrorBody
from app.grades import chain, live, trust
from app.grades.models import CLASS, MAX_POINTS, REASON_MAX, Grade, GradeEvent
from app.grades.scope import may_teach, visible_grades, writes_everywhere
from app.settings import get_settings
from app.structure.models import GroupMember, Lesson, Term
from app.structure.scope import visible_lessons
from app.structure.weeks import education_week

router = APIRouter(
    prefix="/grades",
    tags=["grades"],
    responses={
        401: {"model": ErrorBody},
        403: {"model": ErrorBody},
        404: {"model": ErrorBody},
        422: {"model": ErrorBody},
    },
)

NOT_FOUND = ApiError(404, "not_found", "Not found")
NOT_YOUR_CLASS = ApiError(403, "forbidden", "Only the teacher of this class sets its grades")

Reader = Annotated[Principal, Depends(permit(Permission.GRADES_READ))]
Writer = Annotated[Principal, Depends(permit(Permission.GRADES_WRITE))]
LiveReader = Annotated[Principal, Depends(permit(Permission.GRADES_LIVE))]
ChainVerifier = Annotated[Principal, Depends(permit(Permission.GRADES_CHAIN_VERIFY))]

Points = Annotated[int, Field(ge=0, le=MAX_POINTS)]
Reason = Annotated[str | None, Field(default=None, max_length=REASON_MAX)]
MilestoneKind = Literal["midterm1", "midterm2", "exam"]

# A class on "today" in Kazakhstan (UTC+5) may still be "yesterday" in UTC.
_FUTURE_SLACK = timedelta(days=1)


class GradeOut(BaseModel):
    id: uuid.UUID
    student_id: uuid.UUID
    group_id: uuid.UUID
    term_id: uuid.UUID
    subject_id: uuid.UUID
    kind: str
    lesson_id: uuid.UUID | None
    held_on: date | None
    points: int
    updated_at: datetime


def _out(grade: Grade) -> GradeOut:
    return GradeOut(
        id=grade.id,
        student_id=grade.student_id,
        group_id=grade.group_id,
        term_id=grade.term_id,
        subject_id=grade.subject_id,
        kind=grade.kind,
        lesson_id=grade.lesson_id,
        held_on=grade.held_on,
        points=grade.points,
        updated_at=grade.updated_at,
    )


@router.get("", summary="Grades I may see, filtered by group, subject, term or student")
async def list_grades(
    user: Reader,
    db: TenantSession,
    group_id: uuid.UUID | None = None,
    subject_id: uuid.UUID | None = None,
    term_id: uuid.UUID | None = None,
    student_id: uuid.UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=5000)] = 2000,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[GradeOut]:
    query = select(Grade).where(visible_grades(user))
    for column, value in (
        (Grade.group_id, group_id),
        (Grade.subject_id, subject_id),
        (Grade.term_id, term_id),
        (Grade.student_id, student_id),
    ):
        if value is not None:
            query = query.where(column == value)
    query = query.order_by(Grade.student_id, Grade.kind, Grade.held_on, Grade.id)
    grades = (await db.execute(query.limit(limit).offset(offset))).scalars().all()
    return [_out(g) for g in grades]


# --- writes ----------------------------------------------------------------------------


class ClassGradeIn(BaseModel):
    held_on: date
    points: Points
    reason: Reason = None


class MilestoneGradeIn(BaseModel):
    term_id: uuid.UUID
    points: Points
    reason: Reason = None


def _reason(user: Principal, reason: str | None) -> str | None:
    cleaned = reason.strip() if reason else None
    if writes_everywhere(user) and not cleaned:
        # Ruling 2026-11-12: a correction by the university admin always has a reason.
        raise ApiError(422, "reason_required", "A university admin must give a reason")
    return cleaned or None


async def _student_group(db: AsyncSession, student_id: uuid.UUID) -> uuid.UUID | None:
    return await db.scalar(select(GroupMember.group_id).where(GroupMember.student_id == student_id))


async def _save(
    db: AsyncSession,
    user: Principal,
    request: Request,
    existing: Grade | None,
    key: dict[str, Any],
    points: int,
    reason: str | None,
) -> Grade:
    """Insert or update the grade and append its event. Caller holds the chain lock."""
    if existing is not None and existing.points == points:
        return existing  # nothing changed, nothing to log
    old_points = existing.points if existing is not None else None
    if existing is None:
        grade = Grade(**key, points=points)
        db.add(grade)
    else:
        grade = existing
        grade.points = points
        grade.updated_at = datetime.now(UTC)
    await db.flush()
    client = ClientInfo.of(request)
    assert user.university_id is not None  # noqa: S101  # a tenant session implies it
    await chain.append(
        db,
        user.university_id,
        grade_id=grade.id,
        student_id=grade.student_id,
        group_id=grade.group_id,
        term_id=grade.term_id,
        subject_id=grade.subject_id,
        kind=grade.kind,
        lesson_id=grade.lesson_id,
        held_on=grade.held_on,
        old_points=old_points,
        new_points=points,
        actor_id=user.account_id,
        actor_role=user.role,
        reason=reason,
        ip=client.ip,
        user_agent=client.user_agent,
    )
    await db.refresh(grade)
    university_id, student_id, payload = (
        user.university_id,
        grade.student_id,
        _out(grade).model_dump_json(),
    )

    async def announce() -> None:
        await live.publish(university_id, student_id, payload)

    live.after_commit(db, announce)  # sent only once the grade is committed
    return grade


async def _lock_chain(db: AsyncSession, user: Principal) -> None:
    """Serialise grade writes of one university: no duplicate insert races, no forks."""
    assert user.university_id is not None  # noqa: S101
    await chain.lock(db, user.university_id)


@router.put(
    "/{student_id}/lessons/{lesson_id}",
    summary="Set a student's points for a class on a date",
)
async def set_class_grade(
    student_id: uuid.UUID,
    lesson_id: uuid.UUID,
    body: ClassGradeIn,
    user: Writer,
    db: TenantSession,
    request: Request,
) -> GradeOut:
    reason = _reason(user, body.reason)
    lesson = await db.scalar(select(Lesson).where(Lesson.id == lesson_id, visible_lessons(user)))
    if lesson is None:
        raise NOT_FOUND
    if not (writes_everywhere(user) or (may_teach(user) and lesson.teacher_id == user.account_id)):
        raise NOT_YOUR_CLASS
    if await _student_group(db, student_id) != lesson.group_id:
        raise NOT_FOUND  # not a student of this lesson's group
    term = await db.get(Term, lesson.term_id)
    assert term is not None  # noqa: S101  # FK
    week = education_week(term.starts_on, term.ends_on, body.held_on)
    if week is None:
        raise ApiError(422, "outside_term", "The date is outside the lesson's term")
    if body.held_on.isoweekday() != lesson.weekday:
        raise ApiError(422, "no_class_that_day", "The lesson is not held on that weekday")
    if body.held_on > datetime.now(UTC).date() + _FUTURE_SLACK:
        raise ApiError(422, "in_future", "The class has not happened yet")
    if lesson.week_parity not in ("all", week.parity):
        raise ApiError(422, "no_class_that_week", "The lesson is not held in that week")

    await _lock_chain(db, user)
    existing = await db.scalar(
        select(Grade)
        .where(
            Grade.kind == CLASS,
            Grade.student_id == student_id,
            Grade.lesson_id == lesson.id,
            Grade.held_on == body.held_on,
        )
        .with_for_update()
    )
    key = {
        "student_id": student_id,
        "group_id": lesson.group_id,
        "term_id": lesson.term_id,
        "subject_id": lesson.subject_id,
        "kind": CLASS,
        "lesson_id": lesson.id,
        "held_on": body.held_on,
    }
    return _out(await _save(db, user, request, existing, key, body.points, reason))


@router.put(
    "/{student_id}/subjects/{subject_id}/{kind}",
    summary="Set a student's points for a midterm or the exam of a subject in a term",
)
async def set_milestone_grade(
    student_id: uuid.UUID,
    subject_id: uuid.UUID,
    kind: MilestoneKind,
    body: MilestoneGradeIn,
    user: Writer,
    db: TenantSession,
    request: Request,
) -> GradeOut:
    reason = _reason(user, body.reason)
    group_id = await _student_group(db, student_id)
    if group_id is None:
        raise NOT_FOUND
    taught = (
        select(Lesson.teacher_id)
        .where(
            Lesson.term_id == body.term_id,
            Lesson.group_id == group_id,
            Lesson.subject_id == subject_id,
        )
        .where(visible_lessons(user))
    )
    teachers = set((await db.execute(taught)).scalars().all())
    if not teachers:
        raise NOT_FOUND  # the subject is not taught to the group in that term, or not yours
    if not (writes_everywhere(user) or (may_teach(user) and user.account_id in teachers)):
        raise NOT_YOUR_CLASS

    await _lock_chain(db, user)
    existing = await db.scalar(
        select(Grade)
        .where(
            Grade.kind == kind,
            Grade.student_id == student_id,
            Grade.term_id == body.term_id,
            Grade.subject_id == subject_id,
        )
        .with_for_update()
    )
    key = {
        "student_id": student_id,
        "group_id": group_id,
        "term_id": body.term_id,
        "subject_id": subject_id,
        "kind": kind,
        "lesson_id": None,
        "held_on": None,
    }
    return _out(await _save(db, user, request, existing, key, body.points, reason))


# --- audit -----------------------------------------------------------------------------


class GradeEventOut(BaseModel):
    seq: int
    occurred_at: datetime
    actor_id: uuid.UUID
    actor_name: str | None
    actor_role: str
    old_points: int | None
    new_points: int
    reason: str | None
    # The chain link: `prev_hash` is the `hash` of event `seq - 1` of the university (64
    # zeros for the first). Only for those who verify the chain (rectorate, admin): every
    # other hashed field is in this answer, so with the hash an ordinary reader could
    # brute-force the two that are not, the actor's IP (2^32 guesses) and user agent.
    prev_hash: str | None
    hash: str | None


class GradeHistory(BaseModel):
    grade: GradeOut
    events: list[GradeEventOut]
    intact: bool = Field(
        description="Every event hashes correctly and links to its stored predecessor"
    )


class ChainOut(BaseModel):
    ok: bool
    events: int
    first_broken_seq: int | None
    unlogged_grades: int


@router.get("/chain", summary="Verify the grade audit chain of my university")
async def verify_chain(user: ChainVerifier, db: TenantSession) -> ChainOut:
    assert user.university_id is not None  # noqa: S101
    check = await chain.verify(db, user.university_id)
    return ChainOut(
        ok=check.ok,
        events=check.events,
        first_broken_seq=check.first_broken_seq,
        unlogged_grades=check.unlogged_grades,
    )


# --- trust (DF11) ----------------------------------------------------------------------


class DrillIn(BaseModel):
    seq: Annotated[int, Field(ge=1)]
    attack: trust.Attack
    points: Points | None = None


class BrokenLinkOut(BaseModel):
    seq: int
    field: Literal["hash", "prev_hash"]
    stored: str
    expected: str


class TipOut(BaseModel):
    seq: int
    real_hash: str
    forged_hash: str
    matches: bool


class DrillOut(BaseModel):
    attack: trust.Attack
    seq: int
    grade_id: uuid.UUID
    points_before: int
    points_after: int
    checked_events: int
    grade_matches_log: bool
    first_broken_seq: int | None
    broken: BrokenLinkOut | None
    tip: TipOut
    detected: bool
    caught_by: trust.CaughtBy | None


def _forge_rows(
    rows: Sequence[Row[Any]],
    prev_hash: str,
    grade_points: int,
    attack: trust.Attack,
    points: int | None,
) -> trust.Drill:
    events = [trust.EventCopy(*tuple(row)) for row in rows]
    return trust.forge(events, prev_hash, grade_points, attack, points)


@router.post(
    "/chain/drill",
    summary="Try to forge a copy of the grade chain from event seq and see what catches it",
)
async def chain_drill(body: DrillIn, user: ChainVerifier, db: TenantSession) -> DrillOut:
    assert user.university_id is not None  # noqa: S101
    # Belt and braces: the drill only reads; Postgres refuses any write from here on.
    await db.execute(text("SET LOCAL transaction_read_only = on"))
    # Plain columns, not ORM entities: tens of thousands of events load several times
    # faster and lighter without the identity map.
    rows = (
        await db.execute(
            select(*(getattr(GradeEvent, name) for name in trust.EVENT_COLUMNS))
            .where(GradeEvent.university_id == user.university_id)
            .where(GradeEvent.seq >= body.seq)
            .order_by(GradeEvent.seq)
        )
    ).all()
    if not rows or rows[0].seq != body.seq:
        raise NOT_FOUND
    prev_hash = chain.GENESIS
    if body.seq > 1:
        stored = await db.scalar(
            select(GradeEvent.hash).where(
                GradeEvent.university_id == user.university_id, GradeEvent.seq == body.seq - 1
            )
        )
        if stored is None:
            raise NOT_FOUND
        prev_hash = stored
    grade_points = await db.scalar(select(Grade.points).where(Grade.id == rows[0].grade_id))
    assert grade_points is not None  # noqa: S101  # FK
    if body.points is not None:
        current = grade_points if body.attack == "grade" else rows[0].new_points
        if body.points == current:
            raise ApiError(422, "nothing_to_forge", "The forged points equal the real ones")
    # Hashing the whole tail takes up to seconds of CPU on a small server: off the event
    # loop, so other requests (and the live grade streams) are served meanwhile.
    drill = await anyio.to_thread.run_sync(
        _forge_rows, rows, prev_hash, grade_points, body.attack, body.points
    )
    broken = drill.broken
    return DrillOut(
        attack=drill.attack,
        seq=drill.seq,
        grade_id=drill.grade_id,
        points_before=drill.points_before,
        points_after=drill.points_after,
        checked_events=drill.checked_events,
        grade_matches_log=drill.grade_matches_log,
        first_broken_seq=broken.seq if broken else None,
        broken=BrokenLinkOut(
            seq=broken.seq, field=broken.field, stored=broken.stored, expected=broken.expected
        )
        if broken
        else None,
        tip=TipOut(
            seq=drill.tip.seq,
            real_hash=drill.tip.real_hash,
            forged_hash=drill.tip.forged_hash,
            matches=drill.tip.matches,
        ),
        detected=drill.caught_by is not None,
        caught_by=drill.caught_by,
    )


class BurstOut(BaseModel):
    actor_id: uuid.UUID
    actor_name: str | None
    actor_role: str
    started_at: datetime
    ended_at: datetime
    changes: int
    students: int
    groups: int
    raised: int
    lowered: int
    avg_delta: float
    seqs: list[int]


@router.get("/anomalies", summary="Mass corrections of grades by one person, latest first")
async def grade_anomalies(
    user: ChainVerifier,
    db: TenantSession,
    days: Annotated[int, Query(ge=1, le=365)] = 30,
) -> list[BurstOut]:
    since = datetime.now(UTC) - timedelta(days=days)
    rows = await db.execute(
        select(
            GradeEvent.seq,
            GradeEvent.actor_id,
            GradeEvent.actor_role,
            GradeEvent.occurred_at,
            GradeEvent.student_id,
            GradeEvent.group_id,
            GradeEvent.old_points,
            GradeEvent.new_points,
        ).where(
            GradeEvent.university_id == user.university_id,
            GradeEvent.old_points.is_not(None),
            GradeEvent.occurred_at >= since,
        )
    )
    found = trust.bursts(
        trust.Correction(
            seq=r.seq,
            actor_id=r.actor_id,
            actor_role=r.actor_role,
            occurred_at=r.occurred_at,
            student_id=r.student_id,
            group_id=r.group_id,
            old_points=r.old_points,
            new_points=r.new_points,
        )
        for r in rows
    )
    actors = {b.actor_id for b in found}
    names: dict[uuid.UUID, str | None] = {}
    if actors:
        names = {
            r.id: r.full_name
            for r in await db.execute(select(User.id, User.full_name).where(User.id.in_(actors)))
        }
    return [
        BurstOut(
            actor_id=b.actor_id,
            actor_name=names.get(b.actor_id),
            actor_role=b.actor_role,
            started_at=b.started_at,
            ended_at=b.ended_at,
            changes=b.changes,
            students=b.students,
            groups=b.groups,
            raised=b.raised,
            lowered=b.lowered,
            avg_delta=b.avg_delta,
            seqs=b.seqs,
        )
        for b in found
    ]


@router.get(
    "/live",
    summary="My new grades as they are saved (server-sent events)",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {}}}, 429: {"model": ErrorBody}},
)
async def live_grades(user: LiveReader) -> StreamingResponse:
    assert user.university_id is not None  # noqa: S101
    name = live.channel(user.university_id, user.account_id)
    ttl = get_settings().access_token_ttl_seconds
    if user.token_expires_at is not None:
        # Never outlive the token that opened the stream.
        ttl = min(ttl, int((user.token_expires_at - datetime.now(UTC)).total_seconds()))
    if ttl <= 0:
        raise ApiError(401, "invalid_token", "Invalid or expired token")
    redis = live.client()
    try:
        await live.open_stream(redis, user.account_id, ttl)
    except BaseException:
        await redis.aclose()
        raise

    return StreamingResponse(
        # Releases the counter and the connection even when the client goes away.
        live.relay(
            redis,
            user.account_id,
            name,
            lifetime=ttl,
            still_valid=lambda: session_still_valid(user),
        ),
        media_type="text/event-stream",
        # No caching, and no buffering in a proxy: each event goes out at once.
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@router.get("/{grade_id}/history", summary="Who changed a grade, when and why")
async def grade_history(grade_id: uuid.UUID, user: Reader, db: TenantSession) -> GradeHistory:
    grade = await db.scalar(select(Grade).where(Grade.id == grade_id, visible_grades(user)))
    if grade is None:
        raise NOT_FOUND
    rows = (
        await db.execute(
            select(GradeEvent, User.full_name)
            .outerjoin(User, User.id == GradeEvent.actor_id)
            .where(GradeEvent.grade_id == grade.id)
            .order_by(GradeEvent.seq)
        )
    ).all()
    events = [row[0] for row in rows]
    show_links = allowed(user.role, Permission.GRADES_CHAIN_VERIFY)
    return GradeHistory(
        grade=_out(grade),
        events=[
            GradeEventOut(
                seq=e.seq,
                occurred_at=e.occurred_at,
                actor_id=e.actor_id,
                actor_name=name,
                actor_role=e.actor_role,
                old_points=e.old_points,
                new_points=e.new_points,
                reason=e.reason,
                prev_hash=e.prev_hash if show_links else None,
                hash=e.hash if show_links else None,
            )
            for e, name in rows
        ],
        intact=await chain.verify_events(db, events),
    )
