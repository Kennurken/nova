"""Trust in grades (DF11): the forgery drill and the highlight of mass corrections.

Both are pure functions over rows the API has already read, so they are tested without
a database (tests/test_grade_trust_rules.py).

**The drill** ("try to forge") copies the events of a university's chain from event
`seq` to the tip, forges the copy the way a person with direct database access would,
and checks the copy like `GET /grades/chain` does. Four levels of forger:

- `grade`: changes the points in `grades`, leaves the log alone. Caught because the
  grade no longer equals its latest event (`grade_mismatch`).
- `event`: also changes `new_points` of the event. Caught because the event's stored hash
  no longer matches its fields (`hash`, at `seq`).
- `event_rehash`: also recomputes that event's hash. Caught because the next event still
  points to the old hash (`link`, at `seq + 1`).
- `rewrite_tail`: recomputes every hash after it too. The copy is consistent in itself;
  only the tip hash differs from the real one (`tip`). This is why the tip must also be
  kept outside the database.

The real rows are never changed: the drill works on transient copies inside a read-only
transaction.

**Mass corrections**: one person changing grades that were already set, one after another
with pauses of at most `MAX_GAP`, `MIN_CHANGES` times or more (default 9 in
docs/plans/DEFENSE.md). First entries of a grade do not count.
"""

import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Final, Literal

from app.grades.chain import event_hash, fields_of
from app.grades.models import MAX_POINTS, GradeEvent

Attack = Literal["grade", "event", "event_rehash", "rewrite_tail"]
CaughtBy = Literal["grade_mismatch", "hash", "link", "tip"]

MIN_CHANGES: Final = 10
MAX_GAP: Final = timedelta(minutes=10)
MAX_SEQS: Final = 50


# --- the drill -------------------------------------------------------------------------


@dataclass(frozen=True)
class BrokenLink:
    seq: int
    # "hash": the event's own hash does not match its fields;
    # "prev_hash": the event points to a hash that is not its predecessor's.
    field: Literal["hash", "prev_hash"]
    stored: str
    expected: str


@dataclass(frozen=True)
class Tip:
    seq: int
    real_hash: str
    forged_hash: str

    @property
    def matches(self) -> bool:
        return self.real_hash == self.forged_hash


@dataclass(frozen=True)
class Drill:
    attack: Attack
    seq: int
    grade_id: uuid.UUID
    points_before: int
    points_after: int
    checked_events: int
    grade_matches_log: bool
    broken: BrokenLink | None
    tip: Tip

    @property
    def caught_by(self) -> CaughtBy | None:
        if not self.grade_matches_log:
            return "grade_mismatch"
        if self.broken is not None:
            return "hash" if self.broken.field == "hash" else "link"
        if not self.tip.matches:
            return "tip"
        return None


def copy_event(event: GradeEvent) -> GradeEvent:
    """A transient copy: never added to a session, so nothing of it can be written."""
    return GradeEvent(**fields_of(event), prev_hash=event.prev_hash, hash=event.hash)


def first_break(events: Iterable[GradeEvent], prev_hash: str) -> BrokenLink | None:
    """Like `chain.check_links` for a run of consecutive events, but says what broke."""
    for event in events:
        if event.prev_hash != prev_hash:
            return BrokenLink(event.seq, "prev_hash", event.prev_hash, prev_hash)
        recomputed = event_hash(prev_hash, fields_of(event))
        if event.hash != recomputed:
            return BrokenLink(event.seq, "hash", event.hash, recomputed)
        prev_hash = event.hash
    return None


def default_points(before: int) -> int:
    """The forger's wish when none is given: a top mark, or a zero for one who has it."""
    return MAX_POINTS if before != MAX_POINTS else 0


def forge(
    events: Sequence[GradeEvent],
    prev_hash: str,
    grade_points: int,
    attack: Attack,
    points: int | None = None,
) -> Drill:
    """Forge a copy of `events` (event `seq` to the tip, in order) and check the copy.

    `prev_hash` is the stored hash of the event before the first one (`GENESIS` for
    seq 1), `grade_points` the real points of the first event's grade now.
    """
    if not events:
        raise ValueError("nothing to forge")
    copies = [copy_event(e) for e in events]
    target = copies[0]
    grade_id = target.grade_id
    latest = next(e for e in reversed(copies) if e.grade_id == grade_id)

    if attack == "grade":
        before = grade_points
        after = points if points is not None else default_points(before)
        forged_grade = after
    else:
        before = target.new_points
        after = points if points is not None else default_points(before)
        target.new_points = after
        if attack in ("event_rehash", "rewrite_tail"):
            target.hash = event_hash(target.prev_hash, fields_of(target))
        if attack == "rewrite_tail":
            previous = target.hash
            for event in copies[1:]:
                event.prev_hash = previous
                event.hash = event_hash(previous, fields_of(event))
                previous = event.hash
        # A careful forger keeps the grade equal to its latest event.
        forged_grade = latest.new_points if latest is not target else after

    return Drill(
        attack=attack,
        seq=target.seq,
        grade_id=grade_id,
        points_before=before,
        points_after=after,
        checked_events=len(copies),
        grade_matches_log=forged_grade == latest.new_points,
        broken=first_break(copies, prev_hash),
        tip=Tip(seq=copies[-1].seq, real_hash=events[-1].hash, forged_hash=copies[-1].hash),
    )


# --- mass corrections ------------------------------------------------------------------


@dataclass(frozen=True)
class Correction:
    """An event that changed a grade already set (`old_points` is not null)."""

    seq: int
    actor_id: uuid.UUID
    actor_role: str
    occurred_at: datetime
    student_id: uuid.UUID
    group_id: uuid.UUID
    old_points: int
    new_points: int


@dataclass(frozen=True)
class Burst:
    actor_id: uuid.UUID
    actor_role: str
    started_at: datetime
    ended_at: datetime
    changes: int
    students: int
    groups: int
    raised: int
    lowered: int
    avg_delta: float
    seqs: list[int]


def _burst(run: list[Correction]) -> Burst:
    deltas = [c.new_points - c.old_points for c in run]
    return Burst(
        actor_id=run[0].actor_id,
        actor_role=run[-1].actor_role,
        started_at=run[0].occurred_at,
        ended_at=run[-1].occurred_at,
        changes=len(run),
        students=len({c.student_id for c in run}),
        groups=len({c.group_id for c in run}),
        raised=sum(1 for d in deltas if d > 0),
        lowered=sum(1 for d in deltas if d < 0),
        avg_delta=round(sum(deltas) / len(deltas), 1),
        seqs=[c.seq for c in run[:MAX_SEQS]],
    )


def bursts(
    corrections: Iterable[Correction],
    min_changes: int = MIN_CHANGES,
    max_gap: timedelta = MAX_GAP,
) -> list[Burst]:
    """Runs of `min_changes`+ corrections by one person with pauses of at most `max_gap`,
    the most recent first."""
    found: list[Burst] = []
    run: list[Correction] = []
    for c in sorted(corrections, key=lambda c: (c.actor_id, c.occurred_at, c.seq)):
        if run and (
            c.actor_id != run[-1].actor_id or c.occurred_at - run[-1].occurred_at > max_gap
        ):
            if len(run) >= min_changes:
                found.append(_burst(run))
            run = []
        run.append(c)
    if len(run) >= min_changes:
        found.append(_burst(run))
    return sorted(found, key=lambda b: (b.ended_at, b.started_at), reverse=True)
