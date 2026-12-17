"""Course (year of study) of a group on a date (DF4).

An academic year starts on 1 September. A group admitted in 2026 is on course 1 from
September 2026 to August 2027. Pure functions over dates: the caller says which date.
"""

from datetime import date
from typing import Final

ACADEMIC_YEAR_STARTS: Final = 9  # September
ADMISSION_YEARS: Final = range(1990, 2101)  # the same bounds as the database check
# The longest programmes (medicine) take seven years; an older group has graduated.
MAX_COURSE: Final = 7


def course_on(admission_year: int | None, day: date) -> int | None:
    """None when the year is not known, the group has not started or has graduated."""
    if admission_year is None:
        return None
    academic_year = day.year if day.month >= ACADEMIC_YEAR_STARTS else day.year - 1
    course = academic_year - admission_year + 1
    return course if 1 <= course <= MAX_COURSE else None
