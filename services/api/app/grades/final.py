"""The final grade of a subject in a term (DF9). Pure: no database here.

Owner's ruling of 2026-12-17 (variant A, the credit system of Kazakhstan):

- admission rating = (midterm1 + midterm2) / 2;
- final = 0.6 * admission + 0.4 * exam;
- the exam is open from an admission of 50, and passed from 50 exam points;
- the letter follows the RK scale (`LETTERS`); a failed exam or no admission is F
  whatever the sum.

Every number is rounded to one decimal, half up, as everywhere in the API, and the letter
is read from that rounded number: what the student sees is what is graded. The web app
takes the weights and the scale from the API answer and repeats only the arithmetic,
for the exam slider.
"""

from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from typing import Final

ADMISSION_WEIGHT: Final = Decimal("0.6")
EXAM_WEIGHT: Final = Decimal("0.4")
PASS_MARK: Final = 50  # both for the admission and for the exam
# Lowest final score of each letter, best first.
LETTERS: Final[tuple[tuple[int, str], ...]] = (
    (95, "A"),
    (90, "A-"),
    (85, "B+"),
    (80, "B"),
    (75, "B-"),
    (70, "C+"),
    (65, "C"),
    (60, "C-"),
    (55, "D+"),
    (50, "D"),
    (0, "F"),
)
FAIL: Final = "F"
EXAM_MAX: Final = 100

_TENTH = Decimal("0.1")


def _round(value: Decimal) -> Decimal:
    return value.quantize(_TENTH, rounding=ROUND_HALF_UP)


def admission(midterm1: int | None, midterm2: int | None) -> Decimal | None:
    """None until both midterms are graded."""
    if midterm1 is None or midterm2 is None:
        return None
    return _round(Decimal(midterm1 + midterm2) / 2)


def admitted(admission_rating: Decimal | None) -> bool:
    return admission_rating is not None and admission_rating >= PASS_MARK


def final_score(admission_rating: Decimal, exam: int) -> Decimal:
    return _round(ADMISSION_WEIGHT * admission_rating + EXAM_WEIGHT * exam)


def letter(admission_rating: Decimal, exam: int) -> str:
    if not admitted(admission_rating) or exam < PASS_MARK:
        return FAIL
    score = final_score(admission_rating, exam)
    return next(name for lowest, name in LETTERS if score >= lowest)


@dataclass(frozen=True)
class Need:
    letter: str
    exam: int | None  # lowest exam points for this letter; None: out of reach


def needed_exam(admission_rating: Decimal) -> list[Need]:
    """For every passing letter, the lowest exam score that gives it (or better).

    Checks every whole exam score instead of inverting the formula, so rounding can never
    make the answer one point off from what the student will actually get.
    """
    if not admitted(admission_rating):
        return [Need(name, None) for lowest, name in LETTERS if lowest >= PASS_MARK]
    reach: dict[str, int] = {}
    for exam in range(PASS_MARK, EXAM_MAX + 1):
        score = final_score(admission_rating, exam)
        for lowest, name in LETTERS:
            if lowest >= PASS_MARK and score >= lowest and name not in reach:
                reach[name] = exam
    return [Need(name, reach.get(name)) for lowest, name in LETTERS if lowest >= PASS_MARK]
