"""`demo-slump` (DF9) rules without a database: which grades go down and by whom."""

import uuid
from collections import Counter
from datetime import date, datetime, timedelta

from app.demo.slump import (
    DECREMENT,
    MAX_PER_ACTOR,
    STUDENTS,
    TARGET_DROP,
    UNTOUCHED,
    ClassGrade,
    pick,
    plan,
)
from app.grades.trust import MIN_CHANGES, Correction, bursts
from app.ratings.signals import RECENT_DAYS, recent_change, recent_since

LAST = date(2026, 11, 27)
TEACHER = uuid.UUID(int=1)
OTHER = uuid.UUID(int=2)
_ids = iter(range(10_000, 1_000_000))


def _grade(days_ago: int, points: int, actor: uuid.UUID | None = TEACHER) -> ClassGrade:
    return ClassGrade(uuid.UUID(int=next(_ids)), LAST - timedelta(days=days_ago), points, actor)


def _student(
    level: int = 80, actors: tuple[uuid.UUID | None, ...] = (TEACHER, OTHER)
) -> list[ClassGrade]:
    """Six grades before the recent window and twelve inside it, all at `level`."""
    before = [_grade(RECENT_DAYS + 7 * i, level) for i in range(6)]
    recent = [_grade(2 * i, level, actors[i % len(actors)]) for i in range(12)]
    return before + recent


def _after(grades: list[ClassGrade], lowered: dict[uuid.UUID, int]) -> list[tuple[date, int]]:
    return [(g.held_on, lowered.get(g.grade_id, g.points)) for g in grades]


def test_the_window_is_the_signals_own() -> None:
    assert recent_since(LAST) == LAST - timedelta(days=RECENT_DAYS - 1)


def test_lowers_recent_grades_until_the_drop_is_reached() -> None:
    grades = _student()
    slump = plan(grades, {})
    assert slump is not None
    assert slump.after.drop >= TARGET_DROP
    assert slump.after == recent_change(_after(grades, slump.lowered))
    since = recent_since(LAST)
    for g in grades:
        if g.grade_id in slump.lowered:
            assert g.held_on >= since
            assert slump.lowered[g.grade_id] == g.points - DECREMENT
    # No more than needed: one grade fewer would not reach the drop.
    assert len(slump.lowered) == 5  # 12 recent at 80, 40 off each: 80 - 5 * 40 / 12 = 63.3


def test_clamps_at_zero() -> None:
    grades = _student(level=20)
    slump = plan(grades, {})
    assert slump is not None
    assert set(slump.lowered.values()) == {0}


def test_no_trend_no_slump() -> None:
    assert plan([_grade(i, 80) for i in range(5)], {}) is None  # nothing "before"
    assert plan([], {}) is None


def test_grades_without_an_actor_stay() -> None:
    grades = _student(actors=(TEACHER, None))
    slump = plan(grades, {})
    assert slump is not None
    untouched = {g.grade_id for g in grades if g.actor_id is None}
    assert not untouched & slump.lowered.keys()


def test_one_teacher_never_gets_a_mass_correction() -> None:
    assert MAX_PER_ACTOR == MIN_CHANGES - 1
    # Every recent grade by one teacher who already has corrections in this run.
    assert plan(_student(actors=(TEACHER,)), {TEACHER: MAX_PER_ACTOR}) is None
    slump = plan(_student(actors=(TEACHER,)), {TEACHER: MAX_PER_ACTOR - 5})
    assert slump is not None
    assert len(slump.lowered) == 5

    # Many students of one teacher: some are skipped, and the teacher stays under the cap.
    students = [(f"st.x.{i:02d}", _student(actors=(TEACHER,))) for i in range(6)]
    chosen = pick(students)
    per_actor = Counter(a for _, _, s in chosen for a in s.actors.values())
    assert per_actor[TEACHER] <= MAX_PER_ACTOR
    assert 0 < len(chosen) < STUDENTS

    # What the highlight sees: all of them in one sitting, still no burst.
    t0 = datetime(2026, 12, 18, 10, 0)
    corrections = [
        Correction(
            seq=n,
            actor_id=actor,
            actor_role="teacher",
            occurred_at=t0,
            student_id=uuid.UUID(int=n),
            group_id=uuid.UUID(int=0),
            old_points=80,
            new_points=40,
        )
        for n, actor in enumerate(a for _, _, s in chosen for a in s.actors.values())
    ]
    assert bursts(corrections) == []


def test_picks_students_in_order_and_skips_the_reserved_ones() -> None:
    assert {"st.se243.01", "st.se243.05", "st.se231.04", "st.se231.11"} <= UNTOUCHED
    assert "st.se243.06" not in UNTOUCHED
    students = [
        ("st.se231.04", _student()),
        ("st.se231.01", _student()),
        ("st.se231.02", [_grade(i, 80) for i in range(5)]),  # no trend
        ("st.se231.03", _student()),
        ("st.se231.05", _student()),
        ("st.se231.06", _student()),
    ]
    chosen = pick(students)
    assert [login for login, _, _ in chosen] == ["st.se231.01", "st.se231.03", "st.se231.05"]
    for _, grades, slump in chosen:
        change = recent_change(_after(list(grades), slump.lowered))
        assert change is not None
        assert change.drop >= TARGET_DROP
