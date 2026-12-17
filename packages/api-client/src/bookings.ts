import type { ApiClient } from "./index.js";

/** One pair of the university's daily grid. Times are local, `HH:MM`. */
export interface PairSlotOut {
  number: number;
  starts_at: string;
  ends_at: string;
}

/** A booking as seen in the day view. `by` and `purpose` are null for students. */
export interface BookingRef {
  id: string;
  mine: boolean;
  by: string | null;
  purpose: string | null;
}

export type CellState = "free" | "lesson" | "booking";

export interface BookingCell {
  slot: number;
  state: CellState;
  /** Set when `state` is `booking`. */
  booking: BookingRef | null;
}

export interface RoomDayOut {
  room_id: string;
  building_id: string;
  name: string;
  capacity: number | null;
  /** One cell per pair of the grid, in grid order. */
  cells: BookingCell[];
}

export interface DayOut {
  /** `YYYY-MM-DD` */
  date: string;
  slots: PairSlotOut[];
  rooms: RoomDayOut[];
}

/** A free room that fits the people asked for (DF10). */
export interface FreeRoomOut {
  room_id: string;
  building_id: string;
  name: string;
  capacity: number;
}

export interface BookingIn {
  room_id: string;
  /** `YYYY-MM-DD`, from today up to 30 days ahead. */
  date: string;
  slot: number;
  /** Up to 120 characters. */
  purpose?: string;
}

export interface BookingOut {
  id: string;
  room_id: string;
  date: string;
  slot: number;
  starts_at: string;
  ends_at: string;
  purpose: string;
  by: string;
  mine: boolean;
}

/**
 * Error codes of `book`: `slot_taken` (409, a lesson or another booking),
 * `too_many_bookings` (409, 10 upcoming per person), `date_past`, `date_too_far`,
 * `slot_unknown` (422). A room of another university answers 404.
 */
export type BookingErrorCode =
  "slot_taken" | "too_many_bookings" | "date_past" | "date_too_far" | "slot_unknown";

/** Typed calls for `/bookings/*` (DF2, DF10). Booking itself: teachers, curators, the admin. */
export function createBookingsApi(client: ApiClient) {
  return {
    slots: () => client.get<PairSlotOut[]>("/bookings/slots"),
    day: (date: string, buildingId?: string) =>
      client.get<DayOut>("/bookings/day", { query: { date, building_id: buildingId } }),
    /** Free rooms with at least `seats` places, the tightest fit first. */
    free: (params: { date: string; slot: number; seats: number; buildingId?: string }) =>
      client.get<FreeRoomOut[]>("/bookings/free", {
        query: {
          date: params.date,
          slot: params.slot,
          seats: params.seats,
          building_id: params.buildingId,
        },
      }),
    mine: () => client.get<BookingOut[]>("/bookings/mine"),
    book: (body: BookingIn) => client.post<BookingOut>("/bookings", body),
    /**
     * One's own booking, or any as the university admin; another person's answers 404.
     * A pair that is over answers 409 `booking_past`: it stays in the history.
     */
    cancel: (id: string) => client.delete<undefined>(`/bookings/${id}`),
  };
}

export type BookingsApi = ReturnType<typeof createBookingsApi>;
