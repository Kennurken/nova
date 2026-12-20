"""Which grades the demo university gets: pure rules, no database, no clock.

- Class grades for practices and labs (lectures get none) on every day the lesson was
  held from the first day of the term up to `until`, about three students in four per
  class. `until` is at most `GRADES_UNTIL`, so the set does not grow from day to day.
- Each milestone of every subject for every student once it is due: the first midterm
  after week 8, the second after week 15, the exam once the term is over.

Points come from a hash of the student's login and the grade's key: each student has a
steady level (some strong, some weak) and every grade varies around it. The same inputs
always give the same points, so a second run finds nothing to add.

The web demo (`apps/web/src/demo/gradeRules.ts`) computes the same grades in the
browser instead of shipping them, so the hash is FNV-1a 32 with the murmur3 finaliser:
cheap and easy to write the same in both languages. Tests on both sides pin the same
values.
"""

from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Final

from app.structure.weeks import education_week, week_start

# The Friday before the demo: grades stop here even if the seed runs later.
GRADES_UNTIL: Final = date(2026, 12, 18)
GRADED_TYPES: Final = frozenset({"practice", "lab"})
MIDTERM1_WEEK: Final = 8
MIDTERM2_WEEK: Final = 15
GRADED_SHARE: Final = 75  # percent of students graded in one class
STRUGGLING_SHARE: Final = 8  # percent of students with a low level


_MASK: Final = 0xFFFFFFFF


def _number(*parts: object) -> int:
    """FNV-1a 32 of the UTF-8 parts joined by `|`, then the murmur3 finaliser."""
    h = 0x811C9DC5
    for byte in "|".join(str(p) for p in parts).encode():
        h = ((h ^ byte) * 0x01000193) & _MASK
    h ^= h >> 16
    h = (h * 0x85EBCA6B) & _MASK
    h ^= h >> 13
    h = (h * 0xC2B2AE35) & _MASK
    h ^= h >> 16
    return h


def level(login: str) -> int:
    """The student's usual points: 50 to 95, and 35 to 44 for the few who fall behind
    (the rating marks an average below 50)."""
    if _number("struggling", login) % 100 < STRUGGLING_SHARE:
        return 35 + _number("level", login) % 10
    return 50 + _number("level", login) % 46


def points(login: str, *key: object) -> int:
    """Points of one grade: the student's level plus or minus up to 15, within 0-100."""
    spread = _number("points", login, *key) % 31 - 15
    return max(0, min(100, level(login) + spread))


def graded_in_class(login: str, *key: object) -> bool:
    """Whether the student got a grade in this class (absent, not asked, ...)."""
    return _number("graded", login, *key) % 100 < GRADED_SHARE


@dataclass(frozen=True)
class LessonDays:
    weekday: int  # ISO, 1 = Monday
    week_parity: str  # all, odd, even
    lesson_type: str


def class_days(lesson: LessonDays, starts_on: date, ends_on: date, until: date) -> Iterator[date]:
    """Every date the lesson was held in its term, up to `until` inclusive."""
    if lesson.lesson_type not in GRADED_TYPES:
        return
    last = min(ends_on, until)
    day = week_start(starts_on) + timedelta(days=lesson.weekday - 1)
    while day <= last:
        week = education_week(starts_on, ends_on, day)
        if week is not None and lesson.week_parity in ("all", week.parity):
            yield day
        day += timedelta(days=7)


def _week_over(starts_on: date, week: int, until: date) -> bool:
    sunday = week_start(starts_on) + timedelta(weeks=week, days=-1)
    return sunday <= until


def midterm1_due(starts_on: date, until: date) -> bool:
    """Whether the week of the first midterm is over by `until`."""
    return _week_over(starts_on, MIDTERM1_WEEK, until)


def milestones_due(starts_on: date, ends_on: date, until: date) -> list[str]:
    """The milestone kinds of a term that have grades by `until`, in order."""
    due = []
    if _week_over(starts_on, MIDTERM1_WEEK, until):
        due.append("midterm1")
    if _week_over(starts_on, MIDTERM2_WEEK, until):
        due.append("midterm2")
    if ends_on <= until:
        due.append("exam")
    return due


def milestone_day(starts_on: date, ends_on: date, kind: str) -> date:
    """The day a milestone reads as set: the Sunday after its week, the exam at term end."""
    if kind == "exam":
        return ends_on
    week = MIDTERM1_WEEK if kind == "midterm1" else MIDTERM2_WEEK
    return week_start(starts_on) + timedelta(weeks=week, days=-1)
