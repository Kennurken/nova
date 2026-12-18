"""Peer-help rules (DF12) without a database: who may mark, how often, what it is worth."""

import uuid
from dataclasses import replace
from datetime import UTC, date, datetime
from decimal import Decimal

import pytest

from app.help import rules

ME, CLASSMATE = uuid.uuid4(), uuid.uuid4()
GROUP, OTHER_GROUP = uuid.uuid4(), uuid.uuid4()

GOOD = rules.Claim(
    helper_id=ME,
    helped_id=CLASSMATE,
    helper_group=GROUP,
    helped_group=GROUP,
    helper_average=Decimal("85.0"),
    helped_average=Decimal("45.0"),
    helped_grades=2,
)


def test_owner_numbers() -> None:
    # Ruling 2026-12-18, variant A.
    assert rules.HELP_POINTS == 5
    assert rules.STRONG_FROM == 75
    assert rules.BEHIND_BELOW == 60
    assert rules.PAIR_COOLDOWN.days == 7
    assert rules.HELP_POINTS * rules.WEEKLY_MARKS == 15
    assert rules.NOTE_MAX == 200
    assert set(rules.STATUSES) == {"pending", "confirmed", "declined", "revoked"}


def test_a_good_claim() -> None:
    assert rules.claim_problem(GOOD) is None


@pytest.mark.parametrize(
    ("change", "problem"),
    [
        ({"helped_id": ME}, "self_help"),
        ({"helped_group": OTHER_GROUP}, "not_same_group"),
        ({"helped_group": None}, "not_same_group"),
        ({"helper_group": None, "helped_group": None}, "not_same_group"),
        ({"helper_average": None}, "helper_too_weak"),
        ({"helper_average": Decimal("74.9")}, "helper_too_weak"),
        ({"helped_average": Decimal("60.0")}, "helped_not_behind"),
        ({"helped_average": None, "helped_grades": 0}, "helped_not_behind"),
        # Self help wins over everything else, then the group, then the helper.
        ({"helped_id": ME, "helper_average": None}, "self_help"),
        ({"helped_group": OTHER_GROUP, "helper_average": None}, "not_same_group"),
        ({"helper_average": Decimal(10), "helped_average": Decimal(90)}, "helper_too_weak"),
    ],
)
def test_claim_problems(change: dict[str, object], problem: str) -> None:
    assert rules.claim_problem(replace(GOOD, **change)) == problem  # type: ignore[arg-type]


def test_edges_of_strong_and_behind() -> None:
    assert rules.strong(Decimal("75.0"))
    assert not rules.strong(Decimal("74.9"))
    assert not rules.strong(None)
    assert rules.behind(Decimal("59.9"), 1)
    assert not rules.behind(Decimal("60.0"), 3)
    assert not rules.behind(Decimal("0"), 0)  # no grades: nobody is behind
    assert not rules.behind(None, 0)


@pytest.mark.parametrize(
    ("now", "monday"),
    [
        # Wednesday 11:00 local (UTC+5).
        (datetime(2026, 12, 16, 6, 0, tzinfo=UTC), datetime(2026, 12, 13, 19, 0, tzinfo=UTC)),
        # Monday 00:00 local is already the new week.
        (datetime(2026, 12, 13, 19, 0, tzinfo=UTC), datetime(2026, 12, 13, 19, 0, tzinfo=UTC)),
        # Sunday 23:59 local is still the old one, though it is Sunday in UTC as well.
        (datetime(2026, 12, 13, 18, 59, tzinfo=UTC), datetime(2026, 12, 6, 19, 0, tzinfo=UTC)),
    ],
)
def test_the_week_starts_on_local_monday(now: datetime, monday: datetime) -> None:
    assert rules.week_start(now) == monday


def test_term_start_is_local_midnight() -> None:
    assert rules.term_start(date(2026, 9, 1)) == datetime(2026, 8, 31, 19, 0, tzinfo=UTC)


def test_cooldown_and_weekly_limit() -> None:
    now = datetime(2026, 12, 16, 6, 0, tzinfo=UTC)
    assert rules.cooldown_since(now) == datetime(2026, 12, 9, 6, 0, tzinfo=UTC)
    assert rules.limit_problem(0, 0) is None
    assert rules.limit_problem(0, rules.WEEKLY_MARKS - 1) is None
    assert rules.limit_problem(0, rules.WEEKLY_MARKS) == "weekly_limit"
    assert rules.limit_problem(1, 0) == "pair_cooldown"
    assert rules.limit_problem(1, rules.WEEKLY_MARKS) == "pair_cooldown"


def test_statuses() -> None:
    assert [rules.points(s) for s in rules.STATUSES] == [0, 5, 0, 0]
    assert [s for s in rules.STATUSES if rules.decidable(s)] == ["pending"]
    assert [s for s in rules.STATUSES if rules.revocable(s)] == ["pending", "confirmed"]
    assert set(rules.COUNTED) == {"pending", "confirmed"}  # declined and revoked do not


def test_pick_helpers() -> None:
    def c(name: str, average: str) -> rules.Candidate:
        return rules.Candidate(uuid.uuid4(), name, Decimal(average))

    picked = rules.pick_helpers(
        [c("D", "80.0"), c("A", "74.9"), c("C", "95.5"), c("B", "80.0"), c("E", "75.0")]
    )
    assert [p.full_name for p in picked] == ["C", "B", "D"]  # best first, a tie by name
    assert rules.pick_helpers([]) == []
