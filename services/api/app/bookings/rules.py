"""Booking rules (DF2, DF10) as pure functions: no database, no clock.

The caller passes `now`; the rules turn it into the university's local date and time.
"""

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Final, Literal

from app.structure.weeks import education_week

# Kazakhstan has one time zone, UTC+5, since 1 March 2024. There is no per-university
# zone yet; when a university abroad comes, it becomes a column of `universities`.
LOCAL_TZ: Final = timezone(timedelta(hours=5))
HORIZON_DAYS: Final = 30  # how far ahead a room can be booked
ACTIVE_LIMIT: Final = 10  # future bookings one person may hold at once

DateProblem = Literal["date_past", "date_too_far"]


def local_now(now: datetime) -> datetime:
    return now.astimezone(LOCAL_TZ)


def date_problem(day: date, slot_ends_at: time, now: datetime) -> DateProblem | None:
    """Why a slot cannot be booked at `now`, or None. A slot that has ended is past."""
    local = local_now(now)
    today = local.date()
    if day < today or (day == today and slot_ends_at <= local.time().replace(tzinfo=None)):
        return "date_past"
    if day > today + timedelta(days=HORIZON_DAYS):
        return "date_too_far"
    return None


@dataclass(frozen=True)
class WeeklyLesson:
    """The parts of a lesson that say when it holds its room."""

    weekday: int  # ISO, 1 = Monday
    starts_at: time
    ends_at: time
    week_parity: str  # all | odd | even
    term_starts_on: date
    term_ends_on: date


def lesson_meets(lesson: WeeklyLesson, day: date) -> bool:
    """Does this weekly lesson take place on `day`: its weekday, inside its term, and
    in a week of its parity."""
    if day.isoweekday() != lesson.weekday:
        return False
    week = education_week(lesson.term_starts_on, lesson.term_ends_on, day)
    if week is None:
        return False
    return lesson.week_parity == "all" or lesson.week_parity == week.parity


def overlaps(a_start: time, a_end: time, b_start: time, b_end: time) -> bool:
    """Half-open intervals: a pair ending at 09:50 does not touch one starting at 09:50."""
    return a_start < b_end and b_start < a_end


def lesson_holds_slot(lesson: WeeklyLesson, day: date, starts_at: time, ends_at: time) -> bool:
    return lesson_meets(lesson, day) and overlaps(
        lesson.starts_at, lesson.ends_at, starts_at, ends_at
    )


@dataclass(frozen=True)
class RoomSeats:
    room_id: uuid.UUID
    building_id: uuid.UUID
    building_name: str
    name: str
    capacity: int | None


def suggest(rooms: Iterable[RoomSeats], seats: int) -> list[RoomSeats]:
    """Free rooms that fit `seats` people, the tightest fit first (DF10).

    A room with no known capacity is never suggested: sending forty students to a room
    nobody measured is worse than suggesting nothing.
    """
    fitting = [r for r in rooms if r.capacity is not None and r.capacity >= seats]
    return sorted(fitting, key=lambda r: (r.capacity, r.building_name, r.name))
