"""Floor plan checks (B6) without a database: the body models and `plan_problem`."""

import uuid
from typing import Any

import pytest
from pydantic import ValidationError

from app.structure.floor_plans import (
    LABEL_MAX,
    SHAPES_MAX,
    FloorPlanIn,
    PlanShape,
    linked_rooms,
    plan_problem,
    stored_room_ids,
)

R1, R2, FOREIGN = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()


def shape(sid: str = "s1", kind: str = "room", **over: Any) -> dict[str, Any]:
    return (
        {"id": sid, "kind": kind, "x": 0, "y": 0, "w": 10, "h": 10}
        | {
            "room_id": None,
            "label": None,
        }
        | over
    )


def plan(*shapes: dict[str, Any], width: int = 100, height: int = 50) -> FloorPlanIn:
    return FloorPlanIn.model_validate(
        {"width": width, "height": height, "shapes": list(shapes), "revision": 0}
    )


def test_a_good_plan_passes() -> None:
    body = plan(
        shape("a", x=0, y=0, w=50, h=50, room_id=str(R1)),
        shape("b", "hall", x=50, y=0, w=50, h=50, room_id=str(R2), label="Актовый зал"),
        shape("c", "corridor", x=0, y=20, w=100, h=10),
        shape("d", "label", label="Вход"),
    )
    assert plan_problem(body, {R1, R2}, set()) is None
    assert linked_rooms(body.shapes) == {R1, R2}


@pytest.mark.parametrize(
    "bad",
    [
        {"x": 91},  # x + w > width
        {"y": 41},  # y + h > height
        {"x": 0, "w": 101},
        {"y": 0, "h": 51},
    ],
)
def test_a_shape_outside_the_sheet(bad: dict[str, Any]) -> None:
    assert plan_problem(plan(shape(**bad)), set(), set()) == (
        "shape_outside_plan",
        "A shape is outside the plan",
    )


def test_a_shape_on_the_edge_is_inside() -> None:
    assert plan_problem(plan(shape(x=90, y=40)), set(), set()) is None


@pytest.mark.parametrize("bad", [{"x": -1}, {"y": -5}, {"w": 0}, {"h": -10}, {"x": 1.5}])
def test_negative_zero_or_fractional_sizes_are_refused_by_the_model(bad: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        plan(shape(**bad))


def test_room_of_another_building_or_university() -> None:
    body = plan(shape(room_id=str(FOREIGN)))
    assert plan_problem(body, set(), set()) == (
        "shape_wrong_room",
        "A room of another building or on a non-room shape",
    )


@pytest.mark.parametrize("kind", ["corridor", "stairs", "elevator", "wc", "entrance", "label"])
def test_room_id_only_on_rooms_and_halls(kind: str) -> None:
    body = plan(shape(kind=kind, room_id=str(R1)))
    assert plan_problem(body, {R1}, set()) == (
        "shape_wrong_room",
        "A room of another building or on a non-room shape",
    )


def test_a_room_twice_on_one_floor() -> None:
    body = plan(shape("a", room_id=str(R1)), shape("b", "hall", x=20, room_id=str(R1)))
    assert plan_problem(body, {R1}, set()) == (
        "room_duplicated_here",
        "A room is placed twice on this floor",
    )


def test_a_room_already_on_another_floor() -> None:
    assert plan_problem(plan(shape(room_id=str(R1))), {R1}, {R1}) == (
        "room_placed_on_another_floor",
        "A room is already on another floor",
    )
    assert plan_problem(plan(shape(room_id=str(R1))), {R1}, {R2}) is None


def test_shape_ids_are_unique_in_a_plan() -> None:
    body = plan(shape("a"), shape("a", x=20))
    assert plan_problem(body, set(), set()) == ("duplicate_shape_id", "Two shapes have the same id")


@pytest.mark.parametrize(
    "body",
    [
        {"width": 100, "height": 50, "shapes": [], "revision": 0, "extra": 1},
        {"width": 100, "height": 50, "shapes": [shape(colour="red")], "revision": 0},
        {"width": 100, "height": 50, "shapes": [shape(kind="pool")], "revision": 0},
        {"width": 100, "height": 50, "shapes": [shape(label="x" * (LABEL_MAX + 1))], "revision": 0},
        {"width": 100, "height": 50, "shapes": [shape(sid="")], "revision": 0},
        {"width": 100, "height": 50, "shapes": [shape(room_id="101")], "revision": 0},
        {"width": 0, "height": 50, "shapes": [], "revision": 0},
        {"width": 100, "height": 50, "shapes": [], "revision": -1},
        {"width": "100", "height": 50, "shapes": [], "revision": 0},
        {"width": 100, "height": 50, "shapes": [], "revision": 0, "floor": 2},
        {
            "width": 100,
            "height": 50,
            "shapes": [shape(sid=f"s{i}") for i in range(SHAPES_MAX + 1)],
            "revision": 0,
        },
        {"width": 100, "height": 50, "shapes": []},
    ],
)
def test_strict_body(body: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        FloorPlanIn.model_validate(body)


def test_stored_shapes_round_trip() -> None:
    body = plan(shape("a", room_id=str(R1)), shape("b", "corridor", x=20))
    stored = [s.model_dump(mode="json") for s in body.shapes]
    assert stored_room_ids(stored) == {R1}
    assert [PlanShape.model_validate(s) for s in stored] == body.shapes
    assert stored_room_ids(None) == set()
