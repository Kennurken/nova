"""DF9 rules without a database: the final grade formula and the curator's signal."""

import uuid
from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.grades import final
from app.ratings import signals

# --- final grade (ruling 2026-12-17, variant A) ----------------------------------------


def test_admission_is_the_mean_of_both_midterms() -> None:
    assert final.admission(70, 81) == Decimal("75.5")
    assert final.admission(70, None) is None
    assert final.admission(None, None) is None


def test_final_is_sixty_forty() -> None:
    assert final.final_score(Decimal("80"), 90) == Decimal("84.0")
    assert final.final_score(Decimal("75.5"), 61) == Decimal("69.7")


@pytest.mark.parametrize(
    ("admission", "exam", "letter"),
    [
        (Decimal("100"), 100, "A"),
        (Decimal("95"), 95, "A"),
        (Decimal("90"), 88, "B+"),  # 54 + 35.2 = 89.2, below the A- line of 90
        (Decimal("80"), 80, "B"),
        (Decimal("50"), 50, "D"),
        (Decimal("49.5"), 100, "F"),  # not admitted, whatever the exam
        (Decimal("100"), 49, "F"),  # failed exam, whatever the sum (79.6)
    ],
)
def test_letter(admission: Decimal, exam: int, letter: str) -> None:
    assert final.letter(admission, exam) == letter


def test_letter_reads_the_rounded_score() -> None:
    # 0.6 * 74.9 + 0.4 * 75 = 74.94 -> 74.9: a B- needs 75.0.
    assert final.letter(Decimal("74.9"), 75) == "C+"
    # 0.6 * 70.9 + 0.4 * 81 = 42.54 + 32.4 = 74.94 -> 74.9.
    assert final.final_score(Decimal("70.9"), 81) == Decimal("74.9")


def test_needed_exam_matches_what_the_formula_gives() -> None:
    admission = Decimal("75.5")
    needs = {n.letter: n.exam for n in final.needed_exam(admission)}
    assert needs["D"] == 50  # the exam pass mark binds before the sum does
    for name, exam in needs.items():
        if exam is None:
            continue
        assert _rank(final.letter(admission, exam)) <= _rank(name)
        if exam > final.PASS_MARK:
            assert _rank(final.letter(admission, exam - 1)) > _rank(name)


def test_needed_exam_out_of_reach_and_not_admitted() -> None:
    needs = {n.letter: n.exam for n in final.needed_exam(Decimal("60"))}
    assert needs["A"] is None  # 36 + 40 = 76 at most
    assert needs["B-"] == 98  # 36 + 0.4 * 98 = 75.2
    assert all(n.exam is None for n in final.needed_exam(Decimal("49.9")))


def _rank(name: str) -> int:
    return [n for _, n in final.LETTERS].index(name)


# --- curator's signal -------------------------------------------------------------------

LAST = date(2026, 12, 10)


def _days(*pairs: tuple[int, int]) -> list[tuple[date, int]]:
    """`(days before LAST, points)`."""
    return [(LAST - timedelta(days=ago), points) for ago, points in pairs]


def test_recent_window_is_28_days_up_to_the_last_grade() -> None:
    grades = _days((0, 50), (10, 50), (27, 50), (28, 80), (40, 80), (60, 80))
    change = signals.recent_change(grades)
    assert change is not None
    assert (change.recent, change.before, change.drop) == (
        Decimal("50.0"),
        Decimal("80.0"),
        Decimal(30),
    )


def test_no_trend_without_three_grades_on_each_side() -> None:
    assert signals.recent_change(_days((0, 40), (5, 40), (30, 90), (40, 90), (50, 90))) is None
    assert signals.recent_change([]) is None


def test_signal_from_a_drop_of_ten_points_biggest_first() -> None:
    a, b, c, d = (uuid.uuid4() for _ in range(4))
    grades = [
        *[(a, *g) for g in _days((0, 70), (1, 70), (2, 70), (30, 80), (31, 80), (32, 80))],
        *[(b, *g) for g in _days((0, 40), (1, 40), (2, 40), (30, 90), (31, 90), (32, 90))],
        *[(c, *g) for g in _days((0, 71), (1, 71), (2, 71), (30, 80), (31, 80), (32, 80))],
        *[(d, *g) for g in _days((0, 95), (1, 95), (2, 95), (30, 60), (31, 60), (32, 60))],
    ]
    found = signals.signals([(a, "A"), (b, "B"), (c, "C"), (d, "D")], grades)
    # a dropped exactly 10 (signal), b 50, c 9 (no), d went up (no).
    assert [s.student_id for s in found] == [b, a]
    assert found[0].change.drop == 50
