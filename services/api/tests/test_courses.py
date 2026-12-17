"""Course of a group on a date (DF4)."""

from datetime import date

import pytest

from app.structure.courses import course_on


@pytest.mark.parametrize(
    ("admitted", "day", "course"),
    [
        (2026, date(2026, 12, 21), 1),
        (2026, date(2027, 8, 31), 1),  # the academic year runs to the end of August
        (2026, date(2027, 9, 1), 2),
        (2024, date(2026, 12, 21), 3),
        (2026, date(2026, 8, 31), None),  # not started yet
        (2020, date(2026, 12, 21), 7),
        (2019, date(2026, 12, 21), None),  # graduated
        (None, date(2026, 12, 21), None),
    ],
)
def test_course_counts_from_the_first_september(
    admitted: int | None, day: date, course: int | None
) -> None:
    assert course_on(admitted, day) == course
