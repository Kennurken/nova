"""The grade audit hash chain as pure functions (AS3): no database needed."""

import uuid
from datetime import UTC, date, datetime, timedelta, timezone
from typing import Any

import pytest

from app.grades.chain import GENESIS, HASHED_FIELDS, canonical, check_links, event_hash
from app.grades.models import GradeEvent

UNIVERSITY = uuid.UUID("00000000-0000-4000-8000-000000000001")


def fields(seq: int, **overrides: Any) -> dict[str, Any]:
    base: dict[str, Any] = {
        "university_id": UNIVERSITY,
        "seq": seq,
        "grade_id": uuid.UUID(int=seq),
        "student_id": uuid.UUID(int=1000),
        "group_id": uuid.UUID(int=2000),
        "term_id": uuid.UUID(int=3000),
        "subject_id": uuid.UUID(int=4000),
        "kind": "class",
        "lesson_id": uuid.UUID(int=5000),
        "held_on": date(2026, 11, 23),
        "old_points": None,
        "new_points": 80,
        "actor_id": uuid.UUID(int=6000),
        "actor_role": "teacher",
        "reason": None,
        "ip": "203.0.113.7",
        "user_agent": "test",
        "occurred_at": datetime(2026, 11, 29, 10, 0, 0, 123456, tzinfo=UTC),
    }
    return base | overrides


def chain_of(count: int) -> list[GradeEvent]:
    events, prev = [], GENESIS
    for seq in range(1, count + 1):
        f = fields(seq)
        event = GradeEvent(**f, prev_hash=prev, hash=event_hash(prev, f))
        events.append(event)
        prev = event.hash
    return events


def test_canonical_form_is_stable_and_covers_every_hashed_field() -> None:
    f = fields(1)
    assert canonical(f) == canonical(dict(reversed(list(f.items()))))
    assert set(HASHED_FIELDS) == set(f)
    assert b'"held_on":"2026-11-23"' in canonical(f)
    assert b'"occurred_at":"2026-11-29T10:00:00.123456+00:00"' in canonical(f)


def test_the_same_moment_in_another_zone_hashes_the_same() -> None:
    almaty = timezone(timedelta(hours=5))
    moment = datetime(2026, 11, 29, 15, 0, 0, 123456, tzinfo=almaty)
    assert event_hash(GENESIS, fields(1)) == event_hash(GENESIS, fields(1, occurred_at=moment))


def test_naive_time_is_refused() -> None:
    with pytest.raises(ValueError, match="timezone-aware"):
        canonical(fields(1, occurred_at=datetime(2026, 11, 29, 10, 0)))


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("new_points", 81),
        ("old_points", 0),
        ("student_id", uuid.UUID(int=1001)),
        ("actor_id", uuid.UUID(int=6001)),
        ("reason", "typo"),
        ("held_on", date(2026, 11, 30)),
        ("occurred_at", datetime(2026, 11, 29, 10, 0, 0, 123457, tzinfo=UTC)),
    ],
)
def test_every_hashed_field_changes_the_hash(name: str, value: Any) -> None:
    assert event_hash(GENESIS, fields(1)) != event_hash(GENESIS, fields(1, **{name: value}))


def test_the_hash_depends_on_the_previous_one() -> None:
    assert event_hash(GENESIS, fields(1)) != event_hash("f" * 64, fields(1))


def test_an_intact_chain_passes() -> None:
    assert check_links(chain_of(5), GENESIS, 1) is None
    assert check_links([], GENESIS, 1) is None


def test_an_edited_event_is_found() -> None:
    events = chain_of(5)
    events[2].new_points = 100  # seq 3 edited in place
    assert check_links(events, GENESIS, 1) == 3


def test_a_rehashed_edit_breaks_the_next_link() -> None:
    events = chain_of(5)
    events[2].new_points = 100
    events[2].hash = event_hash(events[2].prev_hash, fields(3, new_points=100))
    assert check_links(events, GENESIS, 1) == 4


def test_a_deleted_event_is_found() -> None:
    events = chain_of(5)
    del events[1]
    assert check_links(events, GENESIS, 1) == 2


def test_a_run_in_the_middle_is_checked_from_its_predecessor() -> None:
    events = chain_of(5)
    assert check_links(events[2:], events[1].hash, 3) is None
    assert check_links(events[2:], GENESIS, 3) == 3
