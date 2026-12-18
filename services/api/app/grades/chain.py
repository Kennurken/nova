"""The hash chain of the grade audit log (AS3).

Each university has its own chain. Event `seq = n` stores `prev_hash` = the `hash` of
event `n - 1` of the same university (`GENESIS` for `n = 1`) and

    hash = sha256(prev_hash + "\\n" + canonical JSON of the event's fields)

The canonical JSON has sorted keys, no spaces, UUIDs and dates as ISO strings and the
time in UTC with microseconds, so the same row always gives the same bytes. Editing any
hashed field, deleting an event or inserting one in the middle breaks every later link,
and `verify` names the first broken `seq`.

Appending takes a transaction-scoped advisory lock per university, so two teachers
saving at the same moment get consecutive numbers instead of a fork in the chain.
"""

import hashlib
import json
import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any, Final, Protocol

from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession

from app.grades.models import HASH_HEX_LEN, Grade, GradeEvent

GENESIS: Final = "0" * HASH_HEX_LEN

# The fields that go into the hash. Not hashed: `id` (a random surrogate) and `tx_id`
# (the writing transaction, used only by the database trigger).
HASHED_FIELDS: Final = (
    "university_id",
    "seq",
    "grade_id",
    "student_id",
    "group_id",
    "term_id",
    "subject_id",
    "kind",
    "lesson_id",
    "held_on",
    "old_points",
    "new_points",
    "actor_id",
    "actor_role",
    "reason",
    "ip",
    "user_agent",
    "occurred_at",
)

# Built once, in key order: the same bytes as `json.dumps(..., sort_keys=True)` without
# re-sorting the keys and re-creating the encoder for every event.
_SORTED_FIELDS: Final = tuple(sorted(HASHED_FIELDS))
_ENCODER: Final = json.JSONEncoder(separators=(",", ":"), ensure_ascii=False)

_LOCK_SQL: Final = text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))")


def _plain(value: Any) -> Any:
    # Strings, numbers and None stay as they are: checked first, they are most fields.
    if value is None or type(value) is str or type(value) is int:
        return value
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, datetime):
        if value.tzinfo is None:
            raise ValueError("event time must be timezone-aware")
        return value.astimezone(UTC).isoformat(timespec="microseconds")
    if isinstance(value, date):
        return value.isoformat()
    return value


def canonical(fields: dict[str, Any]) -> bytes:
    payload = {name: _plain(fields[name]) for name in _SORTED_FIELDS}
    return _ENCODER.encode(payload).encode()


def _digest(prev_hash: str, canonical_bytes: bytes) -> str:
    return hashlib.sha256(prev_hash.encode() + b"\n" + canonical_bytes).hexdigest()


def event_hash(prev_hash: str, fields: dict[str, Any]) -> str:
    return _digest(prev_hash, canonical(fields))


class HashedEvent(Protocol):
    """What the chain needs of an event: a stored `GradeEvent` or a drill's copy of one.

    `fields_of` also reads every name in `HASHED_FIELDS`.
    """

    @property
    def seq(self) -> int: ...
    @property
    def prev_hash(self) -> str: ...
    @property
    def hash(self) -> str: ...


def fields_of(event: HashedEvent) -> dict[str, Any]:
    return {name: getattr(event, name) for name in HASHED_FIELDS}


def hash_of(prev_hash: str, event: HashedEvent) -> str:
    """`event_hash(prev_hash, fields_of(event))` without the intermediate dict."""
    payload = {name: _plain(getattr(event, name)) for name in _SORTED_FIELDS}
    return _digest(prev_hash, _ENCODER.encode(payload).encode())


async def lock(session: AsyncSession, university_id: uuid.UUID) -> None:
    """Hold the university's chain lock until the transaction ends (re-entrant)."""
    await session.execute(_LOCK_SQL, {"key": f"grade_chain:{university_id}"})


async def append(session: AsyncSession, university_id: uuid.UUID, **values: Any) -> GradeEvent:
    """Add the next event of `university_id`'s chain to `session` and flush it.

    `values` are every hashed field except `university_id`, `seq` and `occurred_at`.
    Call inside the transaction that changes the grade.
    """
    (event,) = await append_many(session, university_id, [values])
    return event


async def append_many(
    session: AsyncSession, university_id: uuid.UUID, rows: Sequence[dict[str, Any]]
) -> list[GradeEvent]:
    """Add consecutive events of `university_id`'s chain, one per item of `rows`, and flush.

    Each item holds the same fields as `append`'s `values`. One lock and one read of the
    chain's tail for the whole batch: the seeding of thousands of grades stays fast.
    """
    await lock(session, university_id)
    last = (
        await session.execute(
            select(GradeEvent.seq, GradeEvent.hash)
            .where(GradeEvent.university_id == university_id)
            .order_by(GradeEvent.seq.desc())
            .limit(1)
        )
    ).one_or_none()
    seq, prev_hash = (last.seq, last.hash) if last is not None else (0, GENESIS)
    events = []
    for values in rows:
        seq += 1
        # Postgres keeps microseconds: the stored time hashes to the same string.
        fields = {
            **values,
            "university_id": university_id,
            "seq": seq,
            "occurred_at": datetime.now(UTC),
        }
        event = GradeEvent(**fields, prev_hash=prev_hash, hash=event_hash(prev_hash, fields))
        events.append(event)
        prev_hash = event.hash
    session.add_all(events)
    await session.flush()
    return events


@dataclass(frozen=True)
class ChainCheck:
    ok: bool
    events: int
    # The first event whose link or hash does not match, None when the chain is intact.
    first_broken_seq: int | None
    # Grades whose points differ from their latest event: changed past the log by
    # someone who could switch the trigger off (the database owner).
    unlogged_grades: int


def check_links(events: Iterable[GradeEvent], prev_hash: str, first_seq: int) -> int | None:
    """The first broken `seq` in consecutive `events`, or None.

    `prev_hash` and `first_seq` say where the run starts: `GENESIS` and 1 for a whole
    chain, or the event just before the run.
    """
    expected_seq = first_seq
    for event in events:
        if (
            event.seq != expected_seq
            or event.prev_hash != prev_hash
            or event.hash != event_hash(prev_hash, fields_of(event))
        ):
            return expected_seq
        prev_hash = event.hash
        expected_seq += 1
    return None


async def _unlogged_grades(session: AsyncSession, university_id: uuid.UUID) -> int:
    """Grades whose points differ from their latest event, or that have no event at all.

    One pass over each table: the latest event of every grade (DISTINCT ON) joined to
    the grades, not a subquery per grade, which on the demo university ran into the
    app role's statement timeout.
    """
    latest = (
        select(GradeEvent.grade_id, GradeEvent.new_points)
        .ext(distinct_on(GradeEvent.grade_id))
        .where(GradeEvent.university_id == university_id)
        .order_by(GradeEvent.grade_id, GradeEvent.seq.desc())
        .subquery("latest")
    )
    count = await session.scalar(
        select(func.count())
        .select_from(Grade)
        .outerjoin(latest, latest.c.grade_id == Grade.id)
        .where(
            Grade.university_id == university_id,
            # No event: NULL is distinct from any points, so the grade counts.
            latest.c.new_points.is_distinct_from(Grade.points),
        )
    )
    return int(count or 0)


async def verify(session: AsyncSession, university_id: uuid.UUID) -> ChainCheck:
    """Walk the whole chain of one university and match every grade to its last event."""
    events = (
        (
            await session.execute(
                select(GradeEvent)
                .where(GradeEvent.university_id == university_id)
                .order_by(GradeEvent.seq)
            )
        )
        .scalars()
        .all()
    )
    broken = check_links(events, GENESIS, 1)
    unlogged = await _unlogged_grades(session, university_id)
    return ChainCheck(
        ok=broken is None and unlogged == 0,
        events=len(events),
        first_broken_seq=broken,
        unlogged_grades=unlogged,
    )


async def verify_events(session: AsyncSession, events: Sequence[GradeEvent]) -> bool:
    """Check a few events (one grade's history) against their direct predecessors.

    Each event must hash correctly and link to the stored hash of event `seq - 1`, which
    must exist. Cheaper than `verify`: it proves these rows were not edited, not that the
    rest of the chain is intact.
    """
    if not events:
        return True
    university_id = events[0].university_id
    wanted = {e.seq - 1 for e in events if e.seq > 1}
    previous: dict[int, str] = {}
    if wanted:
        rows = await session.execute(
            select(GradeEvent.seq, GradeEvent.hash).where(
                GradeEvent.university_id == university_id, GradeEvent.seq.in_(wanted)
            )
        )
        previous = {r.seq: r.hash for r in rows}
    for event in events:
        prev = GENESIS if event.seq == 1 else previous.get(event.seq - 1)
        if prev is None or event.prev_hash != prev:
            return False
        if event.hash != event_hash(prev, fields_of(event)):
            return False
    return True
