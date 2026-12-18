"""Shop rules (DF7) without a database: the points scale, the balance, the catalog."""

import pytest

from app.shop import rules


@pytest.mark.parametrize(
    ("grade", "points"),
    [
        (0, 0),
        (49, 0),
        (50, 1),
        (74, 1),
        (75, 2),
        (89, 2),
        (90, 3),
        (100, 3),
    ],
)
def test_scale_on_its_edges(grade: int, points: int) -> None:
    assert rules.points_for(grade) == points


def test_earned_counts_every_grade() -> None:
    # Pairs of (grade points, how many such grades).
    assert rules.earned([]) == 0
    assert rules.earned([(95, 2), (80, 1), (60, 3), (10, 5)]) == 3 * 2 + 2 + 1 * 3


def test_balance() -> None:
    fresh = rules.Balance(earned=12, spent=0)
    assert fresh.balance == 12
    assert fresh.affords(12)
    assert not fresh.affords(13)

    spent = rules.Balance(earned=12, spent=10)
    assert spent.balance == 2
    assert not spent.affords(10)


def test_a_correction_downwards_leaves_the_balance_below_zero() -> None:
    corrected = rules.Balance(earned=3, spent=10)
    assert corrected.balance == -7
    assert not corrected.affords(1)


def test_catalog() -> None:
    ids = [item.id for item in rules.CATALOG]
    assert len(ids) == len(set(ids))
    assert rules.BY_ID.keys() == set(ids)
    for item in rules.CATALOG:
        assert item.kind in rules.KINDS
        assert 10 <= item.price <= 40  # owner's ruling 2026-12-18
        assert item.id.startswith(f"{item.kind}.")
        assert len(item.id) <= rules.ITEM_ID_MAX
    for kind in rules.KINDS:
        assert 3 <= sum(item.kind == kind for item in rules.CATALOG) <= 4, kind
    assert set(rules.KINDS) == {"theme", "frame", "portfolio"}


def test_unknown_item() -> None:
    assert rules.item("theme.aurora") == rules.Item("theme.aurora", "theme", 30)
    assert rules.item("theme.unknown") is None
    assert rules.item("") is None
