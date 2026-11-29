"""Education weeks of a term (B2): which week number and parity a date falls in.

The rule: week 1 is the Monday-to-Sunday week that contains the first day of the term,
whatever weekday that is. A term starting on a Thursday has a short week 1 (Thursday to
Sunday); the following Monday starts week 2. Dates outside the term have no week.

Pure functions over dates: no clock, no time zone. The caller says which date it means.
"""

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Literal

WeekParity = Literal["odd", "even"]


@dataclass(frozen=True)
class EducationWeek:
    number: int  # 1-based
    parity: WeekParity


def week_start(day: date) -> date:
    """The Monday of the week that contains `day`."""
    return day - timedelta(days=day.weekday())


def education_week(starts_on: date, ends_on: date, day: date) -> EducationWeek | None:
    """The week of `day` in a term running from `starts_on` to `ends_on` (inclusive).

    None before the first day and after the last day of the term.
    """
    if day < starts_on or day > ends_on:
        return None
    number = (day - week_start(starts_on)).days // 7 + 1
    return EducationWeek(number, "odd" if number % 2 else "even")


def week_count(starts_on: date, ends_on: date) -> int:
    """How many education weeks the term spans (the number of its last day's week)."""
    return (ends_on - week_start(starts_on)).days // 7 + 1
