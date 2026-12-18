"""DF11 drill internals as pure functions: light copies and one hash per event."""

import dataclasses

import pytest

from app.grades import trust
from app.grades.chain import GENESIS, HashedEvent, event_hash, fields_of, hash_of
from app.grades.models import GradeEvent
from tests.test_grades_chain import chain_of, fields

ATTACKS = ("grade", "event", "event_rehash", "rewrite_tail")


def test_a_copy_is_built_from_the_drill_columns_in_order() -> None:
    names = tuple(f.name for f in dataclasses.fields(trust.EventCopy))
    assert names == trust.EVENT_COLUMNS
    (event,) = chain_of(1)
    copy = trust.copy_event(event)
    assert all(getattr(copy, name) == getattr(event, name) for name in names)


def test_hashing_an_event_directly_equals_hashing_its_fields() -> None:
    f = fields(1, lesson_id=None, held_on=None, old_points=40, reason='a "quote" é ✓')
    event = GradeEvent(**f, prev_hash=GENESIS, hash="")
    assert hash_of(GENESIS, event) == event_hash(GENESIS, fields_of(event))
    assert hash_of(GENESIS, trust.copy_event(event)) == event_hash(GENESIS, f)


@pytest.mark.parametrize("attack", ATTACKS)
def test_copies_and_stored_events_give_the_same_drill(attack: trust.Attack) -> None:
    events = chain_of(8)
    copies = [trust.copy_event(e) for e in events]
    for start in range(len(events)):
        prev = events[start - 1].hash if start else GENESIS
        assert trust.forge(copies[start:], prev, 80, attack) == trust.forge(
            events[start:], prev, 80, attack
        )


@pytest.mark.parametrize("attack", ATTACKS)
def test_each_event_is_hashed_at_most_once(
    attack: trust.Attack, monkeypatch: pytest.MonkeyPatch
) -> None:
    events = [trust.copy_event(e) for e in chain_of(50)]
    calls = 0
    real = hash_of

    def counting(prev_hash: str, event: HashedEvent) -> str:
        nonlocal calls
        calls += 1
        return real(prev_hash, event)

    monkeypatch.setattr(trust, "hash_of", counting)
    trust.forge(events, GENESIS, 80, attack)
    assert calls <= len(events)
