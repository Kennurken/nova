"""The counting rules of the rating (DF6), without a database."""

import uuid
from decimal import Decimal

from app.ratings.rules import Score, place


def score(name: str, average: str | None, grades: int = 10) -> Score:
    return Score(
        student_id=uuid.uuid5(uuid.NAMESPACE_OID, name),
        full_name=name,
        grades=grades,
        average=Decimal(average) if average is not None else None,
    )


def summary(*scores: Score) -> list[tuple[str | None, int | None, bool, bool]]:
    return [(p.score.full_name, p.place, p.podium, p.attention) for p in place(scores)]


def test_best_first_and_the_podium_is_three_places() -> None:
    assert summary(
        score("D", "60.0"), score("A", "91.5"), score("C", "70.1"), score("B", "88")
    ) == [
        ("A", 1, True, False),
        ("B", 2, True, False),
        ("C", 3, True, False),
        ("D", 4, False, False),
    ]


def test_equal_averages_share_a_place_and_skip_the_next() -> None:
    assert [
        (n, p)
        for n, p, _, _ in summary(
            score("D", "70"), score("C", "80"), score("B", "80"), score("A", "90")
        )
    ] == [("A", 1), ("B", 2), ("C", 2), ("D", 4)]


def test_attention_is_below_fifty_and_never_stands_on_the_podium() -> None:
    assert summary(score("A", "50.0"), score("B", "49.9")) == [
        ("A", 1, True, False),
        ("B", 2, False, True),
    ]


def test_too_few_grades_give_no_place_and_no_mark() -> None:
    placed = place([score("A", "100", grades=2), score("B", "10", grades=2), score("C", None, 0)])
    assert [p.place for p in placed] == [None, None, None]
    assert [p.average for p in placed] == [None, None, None]
    assert not any(p.podium or p.attention for p in placed)


def test_students_without_a_place_go_last_by_name() -> None:
    assert [
        n for n, *_ in summary(score("B", None, 0), score("Z", "55"), score("A", "99", grades=1))
    ] == ["Z", "A", "B"]


def test_an_empty_group() -> None:
    assert place([]) == []
