"""Which grades the demo university gets: pure rules, no database, no clock.

- Class grades for practices and labs (lectures get none) on every day the lesson was
  held from the first day of the term up to `until`, about three students in four per
  class. `until` is at most `GRADES_UNTIL`, so the set does not grow from day to day.
- The first midterm of every subject for every student, once the week of the midterm
  is over. No second midterm or exam: the demo takes place before them.

Points come from SHA-256 of the student's login and the grade's key: each student has
a steady level (some strong, some weak) and every grade varies around it. The same
inputs always give the same points, so a second run finds nothing to add.
"""

import hashlib
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Final

from app.structure.weeks import education_week, week_start

# The Friday before the demo: grades stop here even if the seed runs later.
GRADES_UNTIL: Final = date(2026, 11, 27)
GRADED_TYPES: Final = frozenset({"practice", "lab"})
MIDTERM1_WEEK: Final = 8
GRADED_SHARE: Final = 75  # percent of students graded in one class


def _number(*parts: object) -> int:
    digest = hashlib.sha256("|".join(str(p) for p in parts).encode()).digest()
    return int.from_bytes(digest[:8], "big")


def level(login: str) -> int:
    """The student's usual points, 50 to 95."""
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


def midterm1_due(starts_on: date, until: date) -> bool:
    """Whether the week of the first midterm is over by `until`."""
    sunday = week_start(starts_on) + timedelta(weeks=MIDTERM1_WEEK, days=-1)
    return sunday <= until
