"""Floor plans (B6): the request and response shapes and the checks that need no database.

The contract is fixed by the web client (`packages/api-client/src/structure.ts`, types
`PlanShape`, `FloorPlanOut`, `FloorPlanIn`) and `docs/plans/U5.md`. A plan is a list of
axis-aligned rectangles in whole decimetres; the whole list is stored in one `jsonb`
value per (building, floor), so the models here are strict (`extra="forbid"`, bounded
sizes and lengths): nothing but these fields ever reaches the column.

`plan_problem` holds every rule that needs only the body plus two sets the endpoint
loads in one query each; it is unit-tested without Postgres.
"""

import uuid
from collections.abc import Collection, Sequence
from datetime import datetime
from typing import Annotated, Final, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt

PlanShapeKind = Literal["room", "hall", "corridor", "stairs", "elevator", "wc", "entrance", "label"]
# Places with a door plate: only these may point at a directory room.
PLACE_KINDS: Final = frozenset({"room", "hall"})

# Sane limits, far above a real floor: 2 km sides, 2000 shapes (a big floor has ~100).
SIDE_MAX: Final = 20_000
SHAPES_MAX: Final = 2_000
SHAPE_ID_MAX: Final = 64
LABEL_MAX: Final = 120  # the editor's field allows 80
# Floors are not tied to a building's height (the directory has none); a wide window
# that still fits SMALLINT and catches nonsense.
FLOOR_MIN: Final = -99
FLOOR_MAX: Final = 999
REVISION_MAX: Final = 2_000_000_000  # the column is INTEGER

Side = Annotated[StrictInt, Field(ge=1, le=SIDE_MAX)]
Coordinate = Annotated[StrictInt, Field(ge=0, le=SIDE_MAX)]


class PlanShape(BaseModel):
    """One rectangle of a plan; later shapes in the list are drawn on top."""

    model_config = ConfigDict(extra="forbid")

    id: Annotated[str, Field(min_length=1, max_length=SHAPE_ID_MAX)]
    kind: PlanShapeKind
    x: Coordinate
    y: Coordinate
    w: Side
    h: Side
    room_id: uuid.UUID | None
    label: Annotated[str, Field(max_length=LABEL_MAX)] | None


class FloorPlanIn(BaseModel):
    """A whole plan to store; `revision` is the one the editor loaded (0 for a new floor)."""

    model_config = ConfigDict(extra="forbid")

    width: Side
    height: Side
    shapes: Annotated[list[PlanShape], Field(max_length=SHAPES_MAX)]
    revision: Annotated[StrictInt, Field(ge=0, le=REVISION_MAX)]


class FloorPlanOut(BaseModel):
    building_id: uuid.UUID
    floor: int
    width: int
    height: int
    shapes: list[PlanShape]
    revision: int  # grows by one on every save
    updated_at: datetime


def linked_rooms(shapes: Sequence[PlanShape]) -> set[uuid.UUID]:
    return {s.room_id for s in shapes if s.room_id is not None}


def stored_room_ids(shapes: object) -> set[uuid.UUID]:
    """Room ids of a plan as stored in `floor_plans.shapes` (written by this module only)."""
    found: set[uuid.UUID] = set()
    if not isinstance(shapes, list):
        return found
    for shape in shapes:
        room_id = shape.get("room_id") if isinstance(shape, dict) else None
        if isinstance(room_id, str):
            found.add(uuid.UUID(room_id))
    return found


def plan_problem(
    plan: FloorPlanIn,
    building_rooms: Collection[uuid.UUID],
    placed_elsewhere: Collection[uuid.UUID],
) -> tuple[str, str] | None:
    """Why the plan cannot be stored (an error code and a message), or None if it can.

    `building_rooms`: which of the plan's room ids are rooms of this building (of this
    university: the query runs under RLS). `placed_elsewhere`: room ids on the building's
    other floors' stored plans. The rules follow the demo mock (`apps/web/src/demo/
    floorPlans.ts`) plus unique shape ids, which the contract promises. The code lets the
    client show the right one of these instead of one message for all of them.
    """
    seen_shapes: set[str] = set()
    seen_rooms: set[uuid.UUID] = set()
    for shape in plan.shapes:
        if shape.id in seen_shapes:
            return "duplicate_shape_id", "Two shapes have the same id"
        seen_shapes.add(shape.id)
        inside = (
            shape.x >= 0
            and shape.y >= 0
            and shape.w > 0
            and shape.h > 0
            and shape.x + shape.w <= plan.width
            and shape.y + shape.h <= plan.height
        )
        if not inside:
            return "shape_outside_plan", "A shape is outside the plan"
        if shape.room_id is None:
            continue
        if shape.kind not in PLACE_KINDS or shape.room_id not in building_rooms:
            return "shape_wrong_room", "A room of another building or on a non-room shape"
        if shape.room_id in placed_elsewhere:
            return "room_placed_on_another_floor", "A room is already on another floor"
        if shape.room_id in seen_rooms:
            return "room_duplicated_here", "A room is placed twice on this floor"
        seen_rooms.add(shape.room_id)
    return None
