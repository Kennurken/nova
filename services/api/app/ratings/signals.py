"""Early signal for the curator (DF9): whose average went down. Pure: no database here.

The numbers are the ones the student sees on their own journal (DF4,
`recentChange` in apps/web/src/routes/grades/gradeStats.ts), so the curator and the
student talk about the same figures:

- only class grades with a date count; midterms and the exam are milestones, not a trend;
- "recent" is the `RECENT_DAYS` up to the student's last graded class, "before" is
  everything earlier in the term;
- both sides need at least `ENOUGH` grades, otherwise there is no trend to speak of;
- a signal is a drop of at least `DROP_POINTS` (owner's default, docs/plans/DEFENSE.md).

The demo mode repeats these rules in `apps/web/src/demo/`.
"""

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Final

RECENT_DAYS: Final = 28
ENOUGH: Final = 3
DROP_POINTS: Final = 10


@dataclass(frozen=True)
class Change:
    recent: Decimal  # rounded to one decimal, like every average in the API
    before: Decimal

    @property
    def drop(self) -> Decimal:
        return self.before - self.recent


@dataclass(frozen=True)
class Signal:
    student_id: uuid.UUID
    full_name: str | None
    change: Change


def _mean(points: list[int]) -> Decimal:
    exact = Decimal(sum(points)) / Decimal(len(points))
    return exact.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)


def recent_since(last: date) -> date:
    """The first day of "recent" when the student's last graded class was on `last`."""
    return last - timedelta(days=RECENT_DAYS - 1)


def recent_change(grades: Iterable[tuple[date, int]]) -> Change | None:
    """`(held_on, points)` of one student's class grades in a term."""
    dated = list(grades)
    if not dated:
        return None
    since = recent_since(max(held_on for held_on, _ in dated))
    recent = [points for held_on, points in dated if held_on >= since]
    before = [points for held_on, points in dated if held_on < since]
    if len(recent) < ENOUGH or len(before) < ENOUGH:
        return None
    return Change(recent=_mean(recent), before=_mean(before))


def signals(
    students: Iterable[tuple[uuid.UUID, str | None]],
    grades: Iterable[tuple[uuid.UUID, date, int]],
) -> list[Signal]:
    """Students whose recent average fell by `DROP_POINTS` or more, biggest drop first."""
    by_student: dict[uuid.UUID, list[tuple[date, int]]] = {}
    for student_id, held_on, points in grades:
        by_student.setdefault(student_id, []).append((held_on, points))
    found: list[Signal] = []
    for student_id, full_name in students:
        change = recent_change(by_student.get(student_id, []))
        if change is not None and change.drop >= DROP_POINTS:
            found.append(Signal(student_id, full_name, change))
    return sorted(found, key=lambda s: (-s.change.drop, s.full_name or "", s.student_id))
