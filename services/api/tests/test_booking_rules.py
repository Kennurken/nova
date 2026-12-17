"""Booking rules (DF2, DF10) without a database: dates, lessons in a slot, suggestions."""

import uuid
from datetime import UTC, date, datetime, time

from app.bookings import rules
from app.bookings.rules import RoomSeats, WeeklyLesson

TERM = (date(2026, 9, 1), date(2027, 1, 17))  # starts on a Tuesday: week 1 is short
# 08:00 in Astana is 03:00 UTC.
MONDAY_8AM = datetime(2026, 12, 14, 3, 0, tzinfo=UTC)


def lesson(weekday: int = 1, parity: str = "all") -> WeeklyLesson:
    return WeeklyLesson(weekday, time(9, 0), time(10, 30), parity, *TERM)


def test_local_time_is_utc_plus_five() -> None:
    assert rules.local_now(datetime(2026, 12, 14, 20, 0, tzinfo=UTC)).date() == date(2026, 12, 15)


def test_a_slot_that_has_ended_is_past() -> None:
    today = date(2026, 12, 14)
    assert rules.date_problem(today, time(8, 0), MONDAY_8AM) == "date_past"
    assert rules.date_problem(today, time(9, 50), MONDAY_8AM) is None
    assert rules.date_problem(date(2026, 12, 13), time(23, 0), MONDAY_8AM) == "date_past"


def test_horizon_is_thirty_days() -> None:
    assert rules.date_problem(date(2027, 1, 13), time(9, 0), MONDAY_8AM) is None
    assert rules.date_problem(date(2027, 1, 14), time(9, 0), MONDAY_8AM) == "date_too_far"


def test_lesson_meets_on_its_weekday_inside_its_term() -> None:
    assert rules.lesson_meets(lesson(1), date(2026, 12, 21))
    assert not rules.lesson_meets(lesson(1), date(2026, 12, 22))  # a Tuesday
    assert not rules.lesson_meets(lesson(1), date(2027, 1, 18))  # the term is over


def test_week_parity() -> None:
    # Week 1 is Mon 31.08 .. Sun 06.09, so Mon 21.12 is in week 17: odd.
    assert rules.lesson_meets(lesson(1, "odd"), date(2026, 12, 21))
    assert not rules.lesson_meets(lesson(1, "even"), date(2026, 12, 21))
    assert rules.lesson_meets(lesson(1, "even"), date(2026, 12, 28))


def test_slot_overlap_is_half_open() -> None:
    monday = date(2026, 12, 21)
    assert rules.lesson_holds_slot(lesson(), monday, time(8, 30), time(9, 50))
    assert rules.lesson_holds_slot(lesson(), monday, time(10, 0), time(11, 20))
    assert not rules.lesson_holds_slot(lesson(), monday, time(10, 30), time(11, 50))
    assert not rules.lesson_holds_slot(lesson(), monday, time(7, 0), time(9, 0))


def room(name: str, capacity: int | None, building: str = "Main") -> RoomSeats:
    return RoomSeats(uuid.uuid4(), uuid.uuid4(), building, name, capacity)


def test_suggest_tightest_fit_first_and_skips_unmeasured_rooms() -> None:
    rooms = [room("101", 120), room("201", 30), room("L1", 20), room("X", None), room("202", 30)]
    names = [r.name for r in rules.suggest(rooms, 25)]
    assert names == ["201", "202", "101"]
    assert rules.suggest(rooms, 121) == []
    assert rules.suggest(rooms, 1)[0].name == "L1"
