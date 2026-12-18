"""Who may mark help, how often, and what it is worth (DF12). Pure: no database, no clock.

Owner's ruling of 2026-12-18, variant A (docs/DECISIONS.md):

- A strong student marks that they helped a classmate who is behind in a subject; the one
  who was helped confirms or declines. A confirmed mark gives the helper `HELP_POINTS`
  shop points (DF7). Grades, averages and the rating never move.
- The average is the one of the journal and the rating: every grade of the subject in
  the current term, rounded to one decimal (`app/ratings/queries.py`).
- Helper: an average of at least `STRONG_FROM`, checked when the mark is made. Helped:
  the same group, at least one grade and an average below `BEHIND_BELOW`, checked when
  the helped person confirms. Nobody helps themselves.
- Privacy: whether a classmate is behind is their own grade data, which the rating hides
  from students. So the helper never learns it from an answer: a mark to a classmate who
  is not behind is made like any other and simply cannot be confirmed (the helped person
  sees why and declines). Suggestions name strong classmates without their averages.
- One mark of a pair (helper, helped) per `PAIR_COOLDOWN`, in any subject, and at most
  `WEEKLY_MARKS` marks of a helper per local week (Monday 00:00, the university's time
  zone): pending and confirmed marks count, declined and revoked ones do not.
- Only the helped person decides a pending mark. The curator of the group, a teacher of
  the subject in the group and the university admin may revoke a pending or confirmed
  mark; a revoked mark gives nothing. The helper may withdraw their own pending mark.
"""

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from typing import Final, Literal, get_args

from app.bookings.rules import LOCAL_TZ, local_now

HELP_POINTS: Final = 5  # shop points of one confirmed mark
STRONG_FROM: Final = 75  # lowest average of a helper
BEHIND_BELOW: Final = 60  # a helped student's average is below this
PAIR_COOLDOWN: Final = timedelta(days=7)
WEEKLY_MARKS: Final = 3  # 15 points a week at most
SUGGESTED_HELPERS: Final = 3  # per subject in the suggestions
NOTE_MAX: Final = 200

Status = Literal["pending", "confirmed", "declined", "revoked"]
STATUSES: Final[tuple[Status, ...]] = get_args(Status)
# Marks that hold a pair's cooldown and a helper's weekly limit.
COUNTED: Final[tuple[Status, ...]] = ("pending", "confirmed")
REVOCABLE: Final[tuple[Status, ...]] = ("pending", "confirmed")

ClaimProblem = Literal["self_help", "not_same_group", "helper_too_weak"]
LimitProblem = Literal["pair_cooldown", "weekly_limit"]


def strong(average: Decimal | None) -> bool:
    return average is not None and average >= STRONG_FROM


def behind(average: Decimal | None, grades: int) -> bool:
    return grades > 0 and average is not None and average < BEHIND_BELOW


@dataclass(frozen=True)
class Claim:
    """What is known when a helper marks help: ids, groups, the helper's average.

    The helped student's average is deliberately not here (see the module docstring)."""

    helper_id: uuid.UUID
    helped_id: uuid.UUID
    helper_group: uuid.UUID | None
    helped_group: uuid.UUID | None
    helper_average: Decimal | None


def claim_problem(claim: Claim) -> ClaimProblem | None:
    """Why this mark may not be made, or None. Checked in this order."""
    if claim.helper_id == claim.helped_id:
        return "self_help"
    if claim.helper_group is None or claim.helper_group != claim.helped_group:
        return "not_same_group"
    if not strong(claim.helper_average):
        return "helper_too_weak"
    return None


def confirmable(helped_average: Decimal | None, helped_grades: int) -> bool:
    """A helped person may confirm only while behind in the subject: help to someone who
    is not behind gives no points. Told to the helped person only."""
    return behind(helped_average, helped_grades)


def week_start(now: datetime) -> datetime:
    """Monday 00:00 of the local week around `now`, as an aware datetime."""
    local = local_now(now)
    monday = local.date() - timedelta(days=local.weekday())
    return datetime.combine(monday, time(0), tzinfo=LOCAL_TZ)


def term_start(starts_on: date) -> datetime:
    """The first moment of a term: 00:00 of its first day, local time."""
    return datetime.combine(starts_on, time(0), tzinfo=LOCAL_TZ)


def cooldown_since(now: datetime) -> datetime:
    """A mark of the pair made after this moment blocks a new one."""
    return now - PAIR_COOLDOWN


def limit_problem(pair_marks_in_cooldown: int, helper_marks_this_week: int) -> LimitProblem | None:
    """Counted marks only (`COUNTED`)."""
    if pair_marks_in_cooldown > 0:
        return "pair_cooldown"
    if helper_marks_this_week >= WEEKLY_MARKS:
        return "weekly_limit"
    return None


def points(status: str) -> int:
    return HELP_POINTS if status == "confirmed" else 0


def decidable(status: str) -> bool:
    """Confirm, decline or withdraw: from pending only."""
    return status == "pending"


def revocable(status: str) -> bool:
    return status in REVOCABLE


@dataclass(frozen=True)
class Candidate:
    student_id: uuid.UUID
    full_name: str | None
    average: Decimal


def pick_helpers(candidates: Iterable[Candidate]) -> list[Candidate]:
    """Strong classmates, the best average first, at most `SUGGESTED_HELPERS`."""
    fitting = [c for c in candidates if strong(c.average)]
    fitting.sort(key=lambda c: (-c.average, c.full_name or "", str(c.student_id)))
    return fitting[:SUGGESTED_HELPERS]
