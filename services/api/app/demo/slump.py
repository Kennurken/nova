"""A slump in the demo university, for the DF9 curator signal to show (`demo-slump`).

The seeded grades are steady around each student's level, so `GET
/ratings/groups/{id}/signals` finds nobody whose average fell. This command picks one
group (with a curator, by code), its latest term with class grades and `STUDENTS`
students of it (by login), and lowers some of their recent class grades by `DECREMENT`
until each one's drop, by the rules of `app/ratings/signals.py`, is at least
`TARGET_DROP`.

Each change goes through the audit chain like a correction in the journal: by the
teacher of that class, marked `SLUMP_AGENT` in `user_agent`. No teacher gets
`MIN_CHANGES` corrections in one run, so the DF11 mass-correction highlight
(`app/grades/trust.py`) does not fire because of this command. Running it again finds
its own events and changes nothing.

With `demo-burst`: run it first, or at least `MAX_GAP` (10 minutes) after this command.
This command leaves demo-burst's grades and teacher alone, and demo-burst leaves corrected
grades alone, but a burst run soon after could take in a teacher's corrections from here.
"""

import uuid
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Final

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.models import User
from app.auth.realm import transaction
from app.demo.burst import BURST_AGENT, demo_university
from app.demo.seed import check_environment
from app.grades import chain
from app.grades.models import CLASS, Grade, GradeEvent
from app.grades.trust import MIN_CHANGES
from app.ratings.signals import Change, recent_change, recent_since
from app.structure.models import GroupMember, Lesson, StudyGroup, Term

STUDENTS: Final = 3
TARGET_DROP: Final = Decimal(15)
DECREMENT: Final = 40
# One run gives each teacher fewer corrections than a mass correction (DF11).
MAX_PER_ACTOR: Final = MIN_CHANGES - 1
SLUMP_AGENT: Final = "demo-slump"
# Accounts used for other checks and the defense rehearsal: their grades stay as seeded.
UNTOUCHED: Final = frozenset(
    {f"st.se243.{n:02d}" for n in range(1, 6)} | {"st.se231.04", "st.se231.11"}
)


@dataclass(frozen=True)
class ClassGrade:
    grade_id: uuid.UUID
    held_on: date
    points: int
    actor_id: uuid.UUID | None  # the teacher of the class; None: not to be touched


@dataclass(frozen=True)
class Slump:
    lowered: dict[uuid.UUID, int]  # grade id -> new points
    actors: dict[uuid.UUID, uuid.UUID]  # grade id -> who corrects it
    before: Change
    after: Change


def _change(grades: Sequence[ClassGrade], lowered: Mapping[uuid.UUID, int]) -> Change | None:
    return recent_change((g.held_on, lowered.get(g.grade_id, g.points)) for g in grades)


def plan(grades: Sequence[ClassGrade], used: Mapping[uuid.UUID, int]) -> Slump | None:
    """Which recent grades of one student to lower so the drop reaches `TARGET_DROP`.

    The highest recent grades go first (they lose the most), each by `DECREMENT` but not
    below 0, and no teacher goes over `MAX_PER_ACTOR` corrections counting `used`
    (this run's corrections so far). None: no trend to speak of, or not reachable."""
    before = _change(grades, {})
    if before is None:
        return None
    since = recent_since(max(g.held_on for g in grades))
    recent = sorted(
        ((g, g.actor_id) for g in grades if g.held_on >= since and g.points > 0),
        key=lambda p: (-p[0].points, p[0].held_on, p[0].grade_id),
    )
    count = dict(used)
    lowered: dict[uuid.UUID, int] = {}
    actors: dict[uuid.UUID, uuid.UUID] = {}
    after: Change | None = before
    for g, actor in recent:
        if after is None or after.drop >= TARGET_DROP:
            break
        if actor is None or count.get(actor, 0) >= MAX_PER_ACTOR:
            continue
        count[actor] = count.get(actor, 0) + 1
        lowered[g.grade_id] = max(0, g.points - DECREMENT)
        actors[g.grade_id] = actor
        after = _change(grades, lowered)  # same dates: never None
    if after is None or after.drop < TARGET_DROP:
        return None
    return Slump(lowered, actors, before, after)


@dataclass(frozen=True)
class StudentSlump:
    login: str
    before: Change
    after: Change
    lowered: int


@dataclass(frozen=True)
class SlumpResult:
    group_code: str | None
    term_code: str | None
    students: list[StudentSlump]

    @property
    def changed(self) -> int:  # 0: already done before, or no group fits
        return sum(s.lowered for s in self.students)


async def _grades(
    db: AsyncSession, group_id: uuid.UUID, term_id: uuid.UUID
) -> dict[uuid.UUID, list[ClassGrade]]:
    """Class grades of the group in the term by student, as the signal reads them."""
    burst = (
        await db.execute(
            select(GradeEvent.grade_id, GradeEvent.actor_id).where(
                GradeEvent.user_agent == BURST_AGENT
            )
        )
    ).all()
    # demo-burst's grades stay as they are, and its teacher corrects nothing more: their
    # burst would otherwise grow by our corrections if we run within `MAX_GAP` of it.
    skip_grades = {r.grade_id for r in burst}
    skip_actors = {r.actor_id for r in burst}
    rows = await db.execute(
        select(Grade.id, Grade.student_id, Grade.held_on, Grade.points, Lesson.teacher_id)
        .outerjoin(Lesson, Lesson.id == Grade.lesson_id)
        .where(
            Grade.group_id == group_id,
            Grade.term_id == term_id,
            Grade.kind == CLASS,
            Grade.held_on.is_not(None),
        )
    )
    found: dict[uuid.UUID, list[ClassGrade]] = {}
    for r in rows:
        skip = r.id in skip_grades or r.teacher_id in skip_actors
        actor = None if skip else r.teacher_id
        found.setdefault(r.student_id, []).append(ClassGrade(r.id, r.held_on, r.points, actor))
    return found


Chosen = tuple[str, Sequence[ClassGrade], Slump]  # login, their grades, what to lower


def pick(students: Iterable[tuple[str, Sequence[ClassGrade]]]) -> list[Chosen]:
    """The first `STUDENTS` students, in the order given, whose slump is reachable while no
    teacher gets more than `MAX_PER_ACTOR` corrections over all of them."""
    used: dict[uuid.UUID, int] = {}
    chosen: list[Chosen] = []
    for login, grades in students:
        if login in UNTOUCHED:
            continue
        slump = plan(grades, used)
        if slump is None or not slump.lowered:
            continue
        for actor in slump.actors.values():
            used[actor] = used.get(actor, 0) + 1
        chosen.append((login, grades, slump))
        if len(chosen) == STUDENTS:
            break
    if any(n > MAX_PER_ACTOR for n in used.values()):
        raise RuntimeError(f"a teacher would get a mass correction: {used}")
    return chosen


async def _choose(db: AsyncSession) -> tuple[str, str, list[Chosen]] | None:
    """The first group with a curator (by code) where `STUDENTS` students can slump."""
    groups = await db.execute(
        select(StudyGroup.id, StudyGroup.code).order_by(
            StudyGroup.curator_id.is_(None), StudyGroup.code
        )
    )
    for group in groups.all():
        term = (
            await db.execute(
                select(Term.id, Term.code)
                .join(Grade, Grade.term_id == Term.id)
                .where(Grade.group_id == group.id, Grade.kind == CLASS)
                .group_by(Term.id, Term.code, Term.starts_on)
                .order_by(Term.starts_on.desc())
                .limit(1)
            )
        ).first()
        if term is None:
            continue
        by_student = await _grades(db, group.id, term.id)
        students = await db.execute(
            select(User.id, User.login)
            .join(GroupMember, GroupMember.student_id == User.id)
            .where(GroupMember.group_id == group.id, User.login.not_in(UNTOUCHED))
            .order_by(User.login)
        )
        chosen = pick((s.login, by_student.get(s.id, [])) for s in students)
        if len(chosen) == STUDENTS:
            return group.code, term.code, chosen
    return None


async def _slump(db: AsyncSession, university_id: uuid.UUID) -> SlumpResult:
    await chain.lock(db, university_id)
    done = await db.scalar(
        select(GradeEvent.id).where(GradeEvent.user_agent == SLUMP_AGENT).limit(1)
    )
    if done is not None:
        return SlumpResult(None, None, [])
    chosen = await _choose(db)
    if chosen is None:
        return SlumpResult(None, None, [])
    group_code, term_code, students = chosen
    actor_ids = {a for *_, slump in students for a in slump.actors.values()}
    role_of = {
        r.id: r.role
        for r in await db.execute(select(User.id, User.role).where(User.id.in_(actor_ids)))
    }
    rows = []
    report = []
    for login, grades, slump in students:
        after = _change(grades, slump.lowered)  # the signal's own rules, once more
        if after is None or after.drop < TARGET_DROP:
            raise RuntimeError(f"{login}: the drop would be {after}, not {TARGET_DROP}+")
        picked = (
            (
                await db.execute(
                    select(Grade)
                    .where(Grade.id.in_(slump.lowered))
                    .order_by(Grade.held_on, Grade.id)
                    .with_for_update()
                )
            )
            .scalars()
            .all()
        )
        for grade in picked:
            old = grade.points
            actor = slump.actors[grade.id]
            grade.points = slump.lowered[grade.id]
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
                    "actor_id": actor,
                    "actor_role": role_of[actor],
                    "reason": None,
                    "ip": None,
                    "user_agent": SLUMP_AGENT,
                }
            )
        report.append(StudentSlump(login, slump.before, slump.after, len(picked)))
    await db.flush()
    await chain.append_many(db, university_id, rows)
    return SlumpResult(group_code, term_code, report)


async def demo_slump(*, force: bool = False) -> SlumpResult:
    check_environment(force=force)
    async with transaction(None) as db:
        university_id = await demo_university(db)
    async with transaction(university_id) as db:
        return await _slump(db, university_id)


def report(result: SlumpResult) -> str:
    if not result.changed:
        return "demo-slump: nothing changed (already done, or no group fits)\n"
    lines = [f"demo-slump: group {result.group_code}, term {result.term_code}\n"]
    for s in result.students:
        lines.append(
            f"  {s.login}: before {s.after.before} -> recent {s.after.recent}"
            f" (was {s.before.recent}), {s.lowered} grades lowered\n"
        )
    return "".join(lines)
