"""DF11 as pure functions: the forgery drill and mass corrections, no database needed."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.grades.chain import GENESIS, check_links, event_hash
from app.grades.models import GradeEvent
from app.grades.trust import Correction, bursts, forge
from tests.test_grades_chain import chain_of, fields

T0 = datetime(2026, 12, 18, 10, 0, tzinfo=UTC)
TEACHER, OTHER = uuid.UUID(int=6000), uuid.UUID(int=6001)


def snapshot(events: list[GradeEvent]) -> list[tuple[int, str, str]]:
    return [(e.new_points, e.prev_hash, e.hash) for e in events]


@pytest.mark.parametrize(
    ("attack", "caught_by", "broken_seq", "field"),
    [
        ("grade", "grade_mismatch", None, None),
        ("event", "hash", 3, "hash"),
        ("event_rehash", "link", 4, "prev_hash"),
        ("rewrite_tail", "tip", None, None),
    ],
)
def test_every_forger_is_caught_by_its_own_check(
    attack: str, caught_by: str, broken_seq: int | None, field: str | None
) -> None:
    events = chain_of(6)
    before = snapshot(events)
    tail = events[2:]  # from seq 3 to the tip
    drill = forge(tail, events[1].hash, grade_points=80, attack=attack, points=95)  # type: ignore[arg-type]

    assert drill.seq == 3
    assert drill.checked_events == 4
    assert (drill.points_before, drill.points_after) == (80, 95)
    assert drill.caught_by == caught_by
    assert (drill.broken.seq if drill.broken else None) == broken_seq
    assert (drill.broken.field if drill.broken else None) == field
    assert drill.tip.seq == 6
    assert drill.tip.matches == (attack != "rewrite_tail")
    # The real rows are untouched and still verify.
    assert snapshot(events) == before
    assert check_links(events, GENESIS, 1) is None


def test_the_hash_break_names_the_stored_and_the_recomputed_hash() -> None:
    events = chain_of(3)
    drill = forge(events, GENESIS, grade_points=80, attack="event", points=10)
    assert drill.broken is not None
    assert drill.broken.stored == events[0].hash
    assert drill.broken.expected != events[0].hash


def test_rehashing_the_last_event_is_seen_only_at_the_tip() -> None:
    events = chain_of(3)
    drill = forge(events[2:], events[1].hash, grade_points=80, attack="event_rehash")
    assert drill.broken is None
    assert drill.caught_by == "tip"


def test_an_old_event_of_a_grade_changed_later_keeps_the_grade_consistent() -> None:
    # seq 1 and seq 3 belong to the same grade; the forger rewrites seq 1.
    events, prev = [], GENESIS
    for seq, grade in ((1, 1), (2, 2), (3, 1)):
        f = fields(seq, grade_id=uuid.UUID(int=grade))
        events.append(GradeEvent(**f, prev_hash=prev, hash=event_hash(prev, f)))
        prev = events[-1].hash
    drill = forge(events, GENESIS, grade_points=80, attack="event", points=5)
    assert drill.grade_matches_log
    assert drill.caught_by == "hash"


def test_no_wish_means_a_top_mark_or_a_zero() -> None:
    events = chain_of(2)
    assert forge(events, GENESIS, grade_points=80, attack="grade").points_after == 100
    assert forge(events, GENESIS, grade_points=100, attack="grade").points_after == 0


def fix(
    seq: int, minute: float, actor: uuid.UUID = TEACHER, old: int = 40, new: int = 75
) -> Correction:
    return Correction(
        seq=seq,
        actor_id=actor,
        actor_role="teacher",
        occurred_at=T0 + timedelta(minutes=minute),
        student_id=uuid.UUID(int=1000 + seq % 4),
        group_id=uuid.UUID(int=2000),
        old_points=old,
        new_points=new,
    )


def test_ten_corrections_in_a_row_are_a_burst() -> None:
    runs = bursts([fix(s, s * 2) for s in range(1, 11)])
    assert len(runs) == 1
    burst = runs[0]
    assert (burst.changes, burst.students, burst.groups) == (10, 4, 1)
    assert (burst.raised, burst.lowered, burst.avg_delta) == (10, 0, 35.0)
    assert burst.seqs == list(range(1, 11))
    assert burst.started_at == T0 + timedelta(minutes=2)


def test_nine_are_not_and_a_long_pause_splits_the_run() -> None:
    assert bursts([fix(s, s) for s in range(1, 10)]) == []
    split = [fix(s, s) for s in range(1, 6)] + [fix(s, s + 30) for s in range(6, 12)]
    assert bursts(split) == []


def test_two_people_never_make_one_burst_and_the_latest_comes_first() -> None:
    mine = [fix(s, s) for s in range(1, 11)]
    theirs = [fix(s, s + 100, actor=OTHER, old=90, new=60) for s in range(11, 23)]
    runs = bursts(theirs + mine)
    assert [b.actor_id for b in runs] == [OTHER, TEACHER]
    assert (runs[0].lowered, runs[0].avg_delta) == (12, -30.0)
