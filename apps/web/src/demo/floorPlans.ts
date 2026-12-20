/**
 * Floor plans of the demo university (FE8, U5): what `GET /structure/floor-plans` answers
 * in demo mode, and where `PUT` keeps an admin's edits until the page reloads.
 *
 * The ground floor of the main building is drawn by hand so the map shows more than a
 * corridor: a lecture hall the width of two rooms, the entrance lobby, a lift. Other
 * floors start from `autoLayout`, the same layout the editor offers for an empty floor.
 */

import type { FloorPlanIn, FloorPlanOut, PlanShape, RoomOut } from "@nova/api-client";
import { FIT_MARGIN, autoLayout, isPlace } from "../lib/plan/geometry";
import { floorOf } from "../lib/roomStatus";

const SEEDED_AT = "2026-12-01T09:00:00Z";

function ground(rooms: readonly RoomOut[]): Omit<FloorPlanOut, "building_id" | "floor"> | null {
  const id = (name: string) => rooms.find((room) => room.name === name)?.id ?? null;
  if (!["101", "102", "103", "104", "105", "106"].every((name) => id(name))) return null;
  const m = FIT_MARGIN;
  const place = (
    sid: string,
    kind: PlanShape["kind"],
    x: number,
    y: number,
    w: number,
    h: number,
    room: string | null = null,
  ): PlanShape => ({
    id: sid,
    kind,
    x: m + x,
    y: m + y,
    w,
    h,
    room_id: room && id(room),
    label: null,
  });
  const shapes: PlanShape[] = [
    place("g-corridor", "corridor", 0, 90, 460, 30),
    place("g-stairs-w", "stairs", 0, 0, 40, 90),
    place("g-hall", "hall", 40, 0, 190, 90, "101"),
    place("g-102", "room", 230, 0, 95, 90, "102"),
    place("g-103", "room", 325, 0, 95, 90, "103"),
    place("g-wc", "wc", 420, 0, 40, 90),
    place("g-lift", "elevator", 0, 120, 40, 70),
    place("g-104", "room", 40, 120, 95, 70, "104"),
    place("g-105", "room", 135, 120, 95, 70, "105"),
    place("g-entrance", "entrance", 230, 120, 95, 70),
    place("g-106", "room", 325, 120, 95, 70, "106"),
    place("g-stairs-e", "stairs", 420, 120, 40, 70),
  ];
  return {
    width: 460 + m * 2,
    height: 190 + m * 2,
    shapes,
    revision: 1,
    updated_at: SEEDED_AT,
  };
}

function seed(buildingId: string, rooms: readonly RoomOut[]): FloorPlanOut[] {
  const mine = rooms.filter((room) => room.building_id === buildingId);
  const floors = [...new Set(mine.map((room) => floorOf(room.name)))].sort((a, b) => a - b);
  return floors.map((floor) => {
    const here = mine.filter((room) => floorOf(room.name) === floor);
    const drawn = floor === 1 ? ground(here) : null;
    return {
      building_id: buildingId,
      floor,
      ...(drawn ?? { ...autoLayout(here), revision: 1, updated_at: SEEDED_AT }),
    };
  });
}

export class FloorPlanError extends Error {
  constructor(
    readonly status: 409 | 422,
    message: string,
    /** Matches `plan_problem`'s codes (services/api/app/structure/floor_plans.py). */
    readonly code?: string,
  ) {
    super(message);
  }
}

/** In-memory floor plans: seeded per building on first read, replaced whole on save. */
export function createFloorPlanStore(allRooms: () => readonly RoomOut[]) {
  const plans = new Map<string, FloorPlanOut[]>();

  function of(buildingId: string): FloorPlanOut[] {
    let list = plans.get(buildingId);
    if (!list) {
      list = seed(buildingId, allRooms());
      plans.set(buildingId, list);
    }
    return list;
  }

  return {
    list(buildingId: string): FloorPlanOut[] {
      return structuredClone(of(buildingId));
    },

    /** The same checks the B6 contract promises (docs/plans/U5.md). */
    put(buildingId: string, floor: number, body: FloorPlanIn): FloorPlanOut {
      const list = of(buildingId);
      const current = list.find((plan) => plan.floor === floor);
      if ((current?.revision ?? 0) !== body.revision) {
        throw new FloorPlanError(409, "The plan was changed by someone else");
      }
      const buildingRooms = new Set(
        allRooms()
          .filter((room) => room.building_id === buildingId)
          .map((room) => room.id),
      );
      const elsewhere = new Set(
        list
          .filter((plan) => plan.floor !== floor)
          .flatMap((plan) => plan.shapes.map((s) => s.room_id))
          .filter((roomId): roomId is string => roomId !== null),
      );
      const seen = new Set<string>();
      for (const s of body.shapes) {
        const inside =
          s.x >= 0 &&
          s.y >= 0 &&
          s.w > 0 &&
          s.h > 0 &&
          s.x + s.w <= body.width &&
          s.y + s.h <= body.height;
        if (!inside) {
          throw new FloorPlanError(422, "A shape is outside the plan", "shape_outside_plan");
        }
        if (s.room_id === null) continue;
        if (!isPlace(s) || !buildingRooms.has(s.room_id)) {
          throw new FloorPlanError(
            422,
            "A room of another building or on a non-room shape",
            "shape_wrong_room",
          );
        }
        if (elsewhere.has(s.room_id)) {
          throw new FloorPlanError(
            422,
            "A room is already on another floor",
            "room_placed_on_another_floor",
          );
        }
        if (seen.has(s.room_id)) {
          throw new FloorPlanError(
            422,
            "A room is placed twice on this floor",
            "room_duplicated_here",
          );
        }
        seen.add(s.room_id);
      }
      const saved: FloorPlanOut = {
        building_id: buildingId,
        floor,
        width: body.width,
        height: body.height,
        shapes: structuredClone(body.shapes),
        revision: body.revision + 1,
        updated_at: new Date().toISOString(),
      };
      plans.set(
        buildingId,
        [...list.filter((plan) => plan.floor !== floor), saved].sort((a, b) => a.floor - b.floor),
      );
      return structuredClone(saved);
    },

    /** A deleted room: unlink it everywhere on this building's stored floors. */
    unlinkRoom(buildingId: string, roomId: string): void {
      const list = of(buildingId);
      let changed = false;
      const updated = list.map((plan) => {
        if (!plan.shapes.some((s) => s.room_id === roomId)) return plan;
        changed = true;
        return {
          ...plan,
          shapes: plan.shapes.map((s) => (s.room_id === roomId ? { ...s, room_id: null } : s)),
          revision: plan.revision + 1,
          updated_at: new Date().toISOString(),
        };
      });
      if (changed) plans.set(buildingId, updated);
    },
  };
}
