"""Education week arithmetic: week 1 is the Monday-to-Sunday week of the term's first day."""

from datetime import date, timedelta

import pytest

from app.structure.weeks import education_week, week_count, week_start

ODD, EVEN = "odd", "even"


def week(starts_on: date, ends_on: date, day: date) -> tuple[int, str] | None:
    found = education_week(starts_on, ends_on, day)
    return None if found is None else (found.number, found.parity)


# Calendar anchors used below (checked by `test_anchor_weekdays`).
MON, TUE, WED, THU, FRI, SAT, SUN = range(7)
ANCHORS = {
    date(2026, 8, 31): MON,
    date(2026, 9, 1): TUE,
    date(2026, 9, 3): THU,
    date(2026, 9, 6): SUN,
    date(2026, 9, 7): MON,
    date(2026, 12, 28): MON,
    date(2027, 1, 1): FRI,
    date(2027, 1, 3): SUN,
    date(2027, 1, 4): MON,
    date(2024, 2, 29): THU,
}


def test_anchor_weekdays() -> None:
    for day, weekday in ANCHORS.items():
        assert day.weekday() == weekday, day


@pytest.mark.parametrize(
    ("day", "monday"),
    [
        (date(2026, 9, 7), date(2026, 9, 7)),  # a Monday is its own week start
        (date(2026, 9, 3), date(2026, 8, 31)),  # Thursday, back across a month boundary
        (date(2026, 9, 6), date(2026, 8, 31)),  # Sunday is the last day of the week
        (date(2027, 1, 1), date(2026, 12, 28)),  # back across a year boundary
        (date(2027, 1, 3), date(2026, 12, 28)),
    ],
)
def test_week_start(day: date, monday: date) -> None:
    assert week_start(day) == monday


class TestTermStartingMidWeek:
    """Thursday 2026-09-03 .. Sunday 2026-12-27: week 1 is four days long."""

    start, end = date(2026, 9, 3), date(2026, 12, 27)

    @pytest.mark.parametrize(
        ("day", "expected"),
        [
            (date(2026, 9, 3), (1, ODD)),  # the first day
            (date(2026, 9, 6), (1, ODD)),  # Sunday of the short first week
            (date(2026, 9, 7), (2, EVEN)),  # the first Monday starts week 2
            (date(2026, 9, 13), (2, EVEN)),
            (date(2026, 9, 14), (3, ODD)),
            (date(2026, 12, 27), (17, ODD)),  # the last day
        ],
    )
    def test_inside(self, day: date, expected: tuple[int, str]) -> None:
        assert week(self.start, self.end, day) == expected

    @pytest.mark.parametrize(
        "day",
        [
            date(2026, 9, 2),  # the day before the start
            date(2026, 8, 31),  # the Monday of week 1 is before the term: still no week
            date(2026, 12, 28),  # the day after the end
            date(2025, 9, 3),
            date(2027, 9, 3),
        ],
    )
    def test_outside(self, day: date) -> None:
        assert week(self.start, self.end, day) is None

    def test_week_count(self) -> None:
        assert week_count(self.start, self.end) == 17


class TestTermStartingOnMonday:
    """Monday 2026-09-07 .. Friday 2026-12-25: every week is full from the start."""

    start, end = date(2026, 9, 7), date(2026, 12, 25)

    @pytest.mark.parametrize(
        ("day", "expected"),
        [
            (date(2026, 9, 7), (1, ODD)),
            (date(2026, 9, 13), (1, ODD)),  # the whole first week, Sunday included
            (date(2026, 9, 14), (2, EVEN)),
            (date(2026, 9, 20), (2, EVEN)),
            (date(2026, 9, 21), (3, ODD)),
            (date(2026, 12, 25), (16, EVEN)),  # the last day, mid-week
        ],
    )
    def test_inside(self, day: date, expected: tuple[int, str]) -> None:
        assert week(self.start, self.end, day) == expected

    def test_day_before_and_after(self) -> None:
        assert week(self.start, self.end, date(2026, 9, 6)) is None
        assert week(self.start, self.end, date(2026, 12, 26)) is None

    def test_week_count(self) -> None:
        assert week_count(self.start, self.end) == 16


class TestTermStartingOnSunday:
    """Sunday 2026-09-06 .. Sunday 2026-09-20: week 1 is that single Sunday."""

    start, end = date(2026, 9, 6), date(2026, 9, 20)

    @pytest.mark.parametrize(
        ("day", "expected"),
        [
            (date(2026, 9, 6), (1, ODD)),
            (date(2026, 9, 7), (2, EVEN)),  # the very next day is already week 2
            (date(2026, 9, 13), (2, EVEN)),
            (date(2026, 9, 14), (3, ODD)),
            (date(2026, 9, 20), (3, ODD)),
        ],
    )
    def test_inside(self, day: date, expected: tuple[int, str]) -> None:
        assert week(self.start, self.end, day) == expected

    def test_day_before_and_after(self) -> None:
        assert week(self.start, self.end, date(2026, 9, 5)) is None
        assert week(self.start, self.end, date(2026, 9, 21)) is None

    def test_week_count(self) -> None:
        assert week_count(self.start, self.end) == 3


class TestTermAcrossTheYearBoundary:
    """Tuesday 2026-09-01 .. Sunday 2027-01-17: weeks keep counting through New Year."""

    start, end = date(2026, 9, 1), date(2027, 1, 17)

    @pytest.mark.parametrize(
        ("day", "expected"),
        [
            (date(2026, 9, 1), (1, ODD)),
            (date(2026, 12, 27), (17, ODD)),
            (date(2026, 12, 28), (18, EVEN)),  # Monday of the week that holds New Year
            (date(2026, 12, 31), (18, EVEN)),
            (date(2027, 1, 1), (18, EVEN)),  # same week on both sides of the year
            (date(2027, 1, 3), (18, EVEN)),
            (date(2027, 1, 4), (19, ODD)),
            (date(2027, 1, 17), (20, EVEN)),  # the last day
        ],
    )
    def test_inside(self, day: date, expected: tuple[int, str]) -> None:
        assert week(self.start, self.end, day) == expected

    def test_day_before_and_after(self) -> None:
        assert week(self.start, self.end, date(2026, 8, 31)) is None
        assert week(self.start, self.end, date(2027, 1, 18)) is None

    def test_week_count(self) -> None:
        assert week_count(self.start, self.end) == 20


def test_leap_day_is_an_ordinary_day() -> None:
    start, end = date(2024, 2, 26), date(2024, 3, 10)
    assert week(start, end, date(2024, 2, 29)) == (1, ODD)
    assert week(start, end, date(2024, 3, 3)) == (1, ODD)
    assert week(start, end, date(2024, 3, 4)) == (2, EVEN)


def test_shortest_term_is_two_days() -> None:
    # Sunday and Monday: two days, two different weeks.
    start, end = date(2026, 9, 6), date(2026, 9, 7)
    assert week(start, end, start) == (1, ODD)
    assert week(start, end, end) == (2, EVEN)
    assert week_count(start, end) == 2


@pytest.mark.parametrize("start_weekday", range(7))
def test_every_day_of_a_term_against_a_plain_walk(start_weekday: int) -> None:
    """Walk a 150-day term day by day and count Mondays by hand, for every start weekday."""
    start = date(2026, 8, 31) + timedelta(days=start_weekday)
    end = start + timedelta(days=149)
    number = 1
    day = start
    while day <= end:
        if day != start and day.weekday() == MON:
            number += 1
        assert week(start, end, day) == (number, ODD if number % 2 else EVEN), day
        day += timedelta(days=1)
    assert week_count(start, end) == number
    assert education_week(start, end, start - timedelta(days=1)) is None
    assert education_week(start, end, end + timedelta(days=1)) is None
