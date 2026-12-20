"""Floor plans of a building (B6): read by everyone, drawn by the university admin.

The contract is in `docs/plans/U5.md` («Контракт для B6») and the web client's types; the
demo mock `apps/web/src/demo/floorPlans.ts` answers the same way. Every query runs in
the caller's tenant session, so RLS keeps it inside the university: a building or room
of another university is simply unknown (404 / 422).

A save locks the building row (`FOR NO KEY UPDATE`) before reading anything, so saves of
one building run one after another: the revision check, the "room placed on another
floor" check and the insert of a floor's first plan cannot race. The unique key
(university, building, floor) stays as the last guard.
"""

import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import Principal, TenantSession
from app.auth.permissions import Permission, permit
from app.auth.realm import USERS, ClientInfo, audit
from app.db.models import Building
from app.errors import ApiError, ErrorBody
from app.structure.floor_plans import (
    FLOOR_MAX,
    FLOOR_MIN,
    FloorPlanIn,
    FloorPlanOut,
    PlanShape,
    linked_rooms,
    plan_problem,
    stored_room_ids,
)
from app.structure.models import FloorPlan, Room

router = APIRouter(
    prefix="/structure",
    tags=["structure"],
    responses={401: {"model": ErrorBody}, 403: {"model": ErrorBody}, 404: {"model": ErrorBody}},
)

NOT_FOUND = ApiError(404, "not_found", "Not found")
STALE = ApiError(409, "conflict", "The plan was changed by someone else")

DirectoryReader = Annotated[Principal, Depends(permit(Permission.DIRECTORY_READ))]
MapEditor = Annotated[Principal, Depends(permit(Permission.MAP_EDIT))]
Floor = Annotated[int, Path(ge=FLOOR_MIN, le=FLOOR_MAX)]


def _plan_out(plan: FloorPlan) -> FloorPlanOut:
    return FloorPlanOut(
        building_id=plan.building_id,
        floor=plan.floor,
        width=plan.width,
        height=plan.height,
        shapes=[PlanShape.model_validate(s) for s in plan.shapes],
        revision=plan.revision,
        updated_at=plan.updated_at,
    )


async def _building_exists(db: AsyncSession, building_id: uuid.UUID, *, lock: bool) -> bool:
    query = select(Building.id).where(Building.id == building_id)
    if lock:
        # Not FOR UPDATE: that would also wait for rooms being added to the building.
        query = query.with_for_update(key_share=True)  # FOR NO KEY UPDATE
    return (await db.execute(query)).scalar_one_or_none() is not None


@router.get("/floor-plans", summary="Stored floor plans of a building")
async def list_floor_plans(
    building_id: uuid.UUID, user: DirectoryReader, db: TenantSession
) -> list[FloorPlanOut]:
    """Every stored plan of the building by floor; a floor nobody has drawn is absent."""
    if not await _building_exists(db, building_id, lock=False):
        raise NOT_FOUND
    plans = await db.execute(
        select(FloorPlan).where(FloorPlan.building_id == building_id).order_by(FloorPlan.floor)
    )
    return [_plan_out(plan) for plan in plans.scalars()]


@router.put(
    "/floor-plans/{building_id}/{floor}",
    responses={409: {"model": ErrorBody}, 422: {"model": ErrorBody}},
    summary="Replace the plan of one floor (university admin, audited)",
)
async def put_floor_plan(
    building_id: uuid.UUID,
    floor: Floor,
    body: FloorPlanIn,
    user: MapEditor,
    db: TenantSession,
    request: Request,
) -> FloorPlanOut:
    """Store the whole plan; `revision` must be the stored one (0 for a floor without one)."""
    if not await _building_exists(db, building_id, lock=True):
        raise NOT_FOUND
    current = (
        await db.execute(
            select(FloorPlan)
            .where(FloorPlan.building_id == building_id, FloorPlan.floor == floor)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if (0 if current is None else current.revision) != body.revision:
        raise STALE

    wanted = linked_rooms(body.shapes)
    building_rooms: set[uuid.UUID] = set()
    if wanted:
        rooms = await db.execute(
            select(Room.id).where(Room.id.in_(wanted), Room.building_id == building_id)
        )
        building_rooms = set(rooms.scalars())
    elsewhere: set[uuid.UUID] = set()
    others = await db.execute(
        select(FloorPlan.shapes).where(
            FloorPlan.building_id == building_id, FloorPlan.floor != floor
        )
    )
    for shapes in others.scalars():
        elsewhere |= stored_room_ids(shapes)
    problem = plan_problem(body, building_rooms, elsewhere)
    if problem is not None:
        code, message = problem
        raise ApiError(422, code, message)

    shapes = [shape.model_dump(mode="json") for shape in body.shapes]
    now = datetime.now(UTC)
    if current is None:
        current = FloorPlan(
            building_id=building_id,
            floor=floor,
            width=body.width,
            height=body.height,
            shapes=shapes,
            revision=1,
            updated_at=now,
            updated_by=user.account_id,
        )
        try:
            async with db.begin_nested():
                db.add(current)
                await db.flush()
        except IntegrityError as exc:
            # Unreachable while the building lock holds; the unique key is the backstop.
            raise STALE from exc
    else:
        current.width = body.width
        current.height = body.height
        current.shapes = shapes
        current.revision = body.revision + 1
        current.updated_at = now
        current.updated_by = user.account_id
        await db.flush()
    audit(
        db,
        USERS,
        "floor_plan_saved",
        ClientInfo.of(request),
        actor_id=user.account_id,
        actor_kind="user",
        building_id=str(building_id),
        floor=floor,
        revision=current.revision,
        shapes=len(shapes),
    )
    await db.flush()
    return _plan_out(current)
