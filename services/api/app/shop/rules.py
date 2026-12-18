"""How shop points are counted and what the shop sells (DF7). Pure: no database here.

Owner's ruling of 2026-12-18 (docs/DECISIONS.md):

- Points are never stored when a grade is given: the grade path and its audit chain stay
  untouched. Earned points are counted from the student's current class grades, the same
  grades the student sees in the journal, by `SCALE`. A grade corrected later changes the
  earned points with it.
- Peer help (DF12, ruling of the same day): each confirmed mark of help a student gave
  adds `HELP_POINTS` (`app/help/rules.py`) to the earned points. Nothing is stored either.
- Spent points are the sum of the prices paid. The balance is earned minus spent; it can
  drop below zero after a correction downwards, and then nothing can be bought.
- The catalog lives here, not in the database. The server sends item ids only; the web
  app names them in kk, ru and en.
- A purchase changes nothing but the look: grades, averages and places stay the same.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from typing import Final, Literal, get_args

Kind = Literal["theme", "frame", "portfolio"]
KINDS: Final[tuple[Kind, ...]] = get_args(Kind)

# (lowest grade points, shop points), best first. A grade below the last row earns 0.
SCALE: Final[tuple[tuple[int, int], ...]] = ((90, 3), (75, 2), (50, 1))

ITEM_ID_MAX: Final = 64


@dataclass(frozen=True)
class Item:
    id: str
    kind: Kind
    price: int


CATALOG: Final[tuple[Item, ...]] = (
    Item("theme.midnight", "theme", 10),
    Item("theme.forest", "theme", 20),
    Item("theme.aurora", "theme", 30),
    Item("theme.cosmos", "theme", 40),
    Item("frame.simple", "frame", 10),
    Item("frame.silver", "frame", 20),
    Item("frame.gold", "frame", 30),
    Item("frame.neon", "frame", 40),
    Item("portfolio.minimal", "portfolio", 10),
    Item("portfolio.grid", "portfolio", 20),
    Item("portfolio.magazine", "portfolio", 30),
    Item("portfolio.gallery", "portfolio", 40),
)

BY_ID: Final[dict[str, Item]] = {item.id: item for item in CATALOG}


def item(item_id: str) -> Item | None:
    return BY_ID.get(item_id)


def points_for(grade_points: int) -> int:
    """Shop points one class grade earns."""
    for lowest, earned in SCALE:
        if grade_points >= lowest:
            return earned
    return 0


def earned(grades: Iterable[tuple[int, int]]) -> int:
    """Total for `(grade points, how many grades)` pairs."""
    return sum(points_for(points) * count for points, count in grades)


@dataclass(frozen=True)
class Balance:
    earned: int  # everything: grades and help
    spent: int
    from_help: int = 0  # the part of `earned` that came from peer help (DF12)

    @property
    def balance(self) -> int:
        return self.earned - self.spent

    def affords(self, price: int) -> bool:
        return self.balance >= price
