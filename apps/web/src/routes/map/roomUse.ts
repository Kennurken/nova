/**
 * What a room is for, read from the timetable: the type of class held there most often
 * in the term. It picks the furniture and the icon on the plan; a room without classes
 * has no use and is drawn plain.
 */
import type { LessonOut, RoomSlotOut } from "@nova/api-client";

export type RoomUse = LessonOut["lesson_type"];

export function roomUses(slots: readonly RoomSlotOut[]): ReadonlyMap<string, RoomUse> {
  const counts = new Map<string, Map<RoomUse, number>>();
  for (const slot of slots) {
    const ofRoom = counts.get(slot.room_id) ?? new Map<RoomUse, number>();
    ofRoom.set(slot.lesson_type, (ofRoom.get(slot.lesson_type) ?? 0) + 1);
    counts.set(slot.room_id, ofRoom);
  }
  const uses = new Map<string, RoomUse>();
  for (const [roomId, ofRoom] of counts) {
    const [top] = [...ofRoom].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    if (top) uses.set(roomId, top[0]);
  }
  return uses;
}
