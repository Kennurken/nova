"""A mass correction in the demo university, for the DF11 highlight to show (`demo-burst`).

One teacher raises `SIZE` of their lowest class grades to passing marks in one sitting,
without a reason: the pattern `GET /grades/anomalies` exists to catch. Each change goes
through the audit chain like a change in the journal would.

This is a separate command on purpose: `seed-demo` keeps the grades exactly as the web
demo mode computes them (`app/demo/fixture.py`), and a burst changes `SIZE` of them.
Running it again finds its own events and changes nothing.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Final

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.models import User
from app.auth.realm import transaction
from app.demo import data
from app.demo.seed import NotAllowedHere, check_environment
from app.grades import chain
from app.grades.models import CLASS, MAX_POINTS, Grade, GradeEvent
from app.structure.models import Lesson

SIZE: Final = 12
LOW: Final = 50  # a grade below this is one a teacher might be asked to "fix"
RAISE: Final = 35
BURST_AGENT: Final = "demo-burst"


@dataclass(frozen=True)
class BurstResult:
    teacher_login: str | None
    changed: int  # 0: already done before, or nothing low enough to raise


async def demo_university(db: AsyncSession) -> uuid.UUID:
    found = (
        await db.execute(
            text("SELECT id FROM platform_list_universities() WHERE slug = :s"), {"s": data.SLUG}
        )
    ).scalar_one_or_none()
    if found is None:
        raise NotAllowedHere("no demo university: run seed-demo first")
    return uuid.UUID(str(found))


async def _burst(db: AsyncSession, university_id: uuid.UUID) -> BurstResult:
    await chain.lock(db, university_id)
    done = await db.scalar(
        select(func.count()).select_from(GradeEvent).where(GradeEvent.user_agent == BURST_AGENT)
    )
    if done:
        return BurstResult(None, 0)
    # Grades nobody has corrected yet: `demo-slump` (DF9) lowers some on purpose.
    corrected = select(GradeEvent.grade_id).where(GradeEvent.old_points.is_not(None))
    low = (Grade.kind == CLASS) & (Grade.points < LOW) & Grade.id.not_in(corrected)
    teacher = (
        await db.execute(
            select(User.id, User.login, User.role)
            .join(Lesson, Lesson.teacher_id == User.id)
            .join(Grade, Grade.lesson_id == Lesson.id)
            .where(low)
            .group_by(User.id, User.login, User.role)
            .order_by(func.count().desc(), User.login)
            .limit(1)
        )
    ).one_or_none()
    if teacher is None:
        return BurstResult(None, 0)
    picked = (
        (
            await db.execute(
                select(Grade)
                .join(Lesson, Lesson.id == Grade.lesson_id)
                .where(low, Lesson.teacher_id == teacher.id)
                .order_by(Grade.points, Grade.held_on.desc(), Grade.id)
                .limit(SIZE)
                .with_for_update(of=Grade)
            )
        )
        .scalars()
        .all()
    )
    rows = []
    for grade in picked:
        old = grade.points
        grade.points = min(MAX_POINTS, old + RAISE)
        grade.updated_at = datetime.now(UTC)
        rows.append(
            {
                "grade_id": grade.id,
                "student_id": grade.student_id,
                "group_id": grade.group_id,
                "term_id": grade.term_id,
                "subject_id": grade.subject_id,
                "kind": grade.kind,
                "lesson_id": grade.lesson_id,
                "held_on": grade.held_on,
                "old_points": old,
                "new_points": grade.points,
                "actor_id": teacher.id,
                "actor_role": teacher.role,
                "reason": None,
                "ip": None,
                "user_agent": BURST_AGENT,
            }
        )
    await db.flush()
    await chain.append_many(db, university_id, rows)
    return BurstResult(teacher.login, len(rows))


async def demo_burst(*, force: bool = False) -> BurstResult:
    check_environment(force=force)
    async with transaction(None) as db:
        university_id = await demo_university(db)
    async with transaction(university_id) as db:
        return await _burst(db, university_id)


def report(result: BurstResult) -> str:
    if not result.changed:
        return "demo-burst: nothing changed (already done, or no low grades)\n"
    return f"demo-burst: {result.teacher_login} raised {result.changed} low grades in one sitting\n"
