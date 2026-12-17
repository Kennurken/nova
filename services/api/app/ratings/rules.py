"""How a rating is counted (DF6). Pure: no database here.

- The average is the mean of every grade of the term (classes, midterms, exam), the same
  number the student sees in the journal, rounded to one decimal.
- A place needs at least `MIN_GRADES` grades: one lucky class is not a first place, and
  one bad class is not a warning.
- Equal averages share a place, and the next place is skipped: 1, 2, 2, 4.
- The podium is places 1 to 3 with an average from `LOW_AVERAGE`.
- "Attention" is an average below `LOW_AVERAGE` (owner's default, docs/plans/DEFENSE.md).

The demo mode repeats these rules in `apps/web/src/demo/rating.ts`.
"""

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal
from typing import Final

MIN_GRADES: Final = 3
LOW_AVERAGE: Final = 50
PODIUM_PLACES: Final = 3


@dataclass(frozen=True)
class Score:
    student_id: uuid.UUID
    full_name: str | None
    grades: int
    average: Decimal | None  # already rounded to one decimal; None without grades


@dataclass(frozen=True)
class Placed:
    score: Score
    place: int | None  # None: not enough grades yet

    @property
    def average(self) -> Decimal | None:
        return None if self.place is None else self.score.average

    @property
    def attention(self) -> bool:
        return self.average is not None and self.average < LOW_AVERAGE

    @property
    def podium(self) -> bool:
        return self.place is not None and self.place <= PODIUM_PLACES and not self.attention


def place(scores: Iterable[Score]) -> list[Placed]:
    """Best first; equal averages by name; students without a place last, by name."""

    def by_name(score: Score) -> tuple[str, str]:
        return (score.full_name or "", str(score.student_id))

    ranked: list[tuple[Decimal, Score]] = []
    waiting: list[Score] = []
    for score in scores:
        if score.average is None or score.grades < MIN_GRADES:
            waiting.append(score)
        else:
            ranked.append((score.average, score))
    ranked.sort(key=lambda pair: (-pair[0], *by_name(pair[1])))

    out: list[Placed] = []
    current = 0
    previous: Decimal | None = None
    for position, (average, score) in enumerate(ranked, start=1):
        if average != previous:
            current, previous = position, average
        out.append(Placed(score, current))
    return out + [Placed(score, None) for score in sorted(waiting, key=by_name)]
