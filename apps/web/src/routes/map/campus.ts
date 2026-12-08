/**
 * The campus as the map sees it (FE8): stored floor plans where an admin drew them, a
 * starting layout from room numbers where nobody has, and where each room is.
 */

import type { FloorPlanOut, PlanShape, RoomOut } from "@nova/api-client";
import { autoLayout } from "../../lib/plan/geometry";
import { floorOf } from "../../lib/roomStatus";

export interface ShownPlan {
  width: number;
  height: number;
  shapes: PlanShape[];
  /** Laid out from room numbers, not drawn by anyone. */
  auto: boolean;
}

export interface Campus {
  floorsOf: (buildingId: string) => number[];
  planOf: (buildingId: string, floor: number) => ShownPlan;
  /** Building and floor of a room: where a plan puts it, else what its number says. */
  whereIs: (roomId: string) => { buildingId: string; floor: number } | null;
}

export function buildCampus(rooms: readonly RoomOut[], plans: readonly FloorPlanOut[]): Campus {
  const placed = new Map<string, { buildingId: string; floor: number }>();
  for (const plan of plans) {
    for (const shape of plan.shapes) {
      if (shape.room_id)
        placed.set(shape.room_id, { buildingId: plan.building_id, floor: plan.floor });
    }
  }
  const byId = new Map(rooms.map((room) => [room.id, room]));
  const whereIs = (roomId: string) => {
    const spot = placed.get(roomId);
    if (spot) return spot;
    const room = byId.get(roomId);
    return room ? { buildingId: room.building_id, floor: floorOf(room.name) } : null;
  };
  const unplaced = (buildingId: string) =>
    rooms.filter((room) => room.building_id === buildingId && !placed.has(room.id));

  const autoCache = new Map<string, ShownPlan>();

  return {
    whereIs,
    floorsOf(buildingId) {
      const floors = new Set<number>();
      for (const plan of plans) if (plan.building_id === buildingId) floors.add(plan.floor);
      for (const room of unplaced(buildingId)) floors.add(floorOf(room.name));
      return [...floors].sort((a, b) => a - b);
    },
    planOf(buildingId, floor) {
      const stored = plans.find((p) => p.building_id === buildingId && p.floor === floor);
      if (stored)
        return { width: stored.width, height: stored.height, shapes: stored.shapes, auto: false };
      const key = `${buildingId}:${floor}`;
      let auto = autoCache.get(key);
      if (!auto) {
        auto = {
          ...autoLayout(unplaced(buildingId).filter((room) => floorOf(room.name) === floor)),
          auto: true,
        };
        autoCache.set(key, auto);
      }
      return auto;
    },
  };
}
