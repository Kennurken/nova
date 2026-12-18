import { fireEvent, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { CampusMap } from "./CampusMap";

const { structureApi, bookingsApi, toast, navigate, search, me } = vi.hoisted(() => ({
  toast: vi.fn(),
  bookingsApi: { day: vi.fn(), book: vi.fn(), cancel: vi.fn(), slots: vi.fn(), free: vi.fn() },
  structureApi: {
    listBuildings: vi.fn(),
    listRooms: vi.fn(),
    listTerms: vi.fn(),
    listLessons: vi.fn(),
    listRoomOccupancy: vi.fn(),
    listFloorPlans: vi.fn(),
  },
  navigate: vi.fn(),
  search: { current: {} as { room?: string } },
  me: { current: { kind: "user", role: "student" } as { kind: string; role: string } },
}));
vi.mock("../../lib/authStore", () => ({ structureApi, bookingsApi }));
vi.mock("../../ui/Toast", () => ({ toast }));
vi.mock("../../lib/useAuth", () => ({ useAuth: () => ({ status: "signed-in", me: me.current }) }));
vi.mock("@tanstack/react-router", () => ({
  useSearch: () => search.current,
  useNavigate: () => navigate,
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));

const MAIN = "b-main";
const rooms = [
  { id: "r101", building_id: MAIN, name: "101" },
  { id: "r201", building_id: MAIN, name: "201" },
  { id: "r202", building_id: MAIN, name: "202" },
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 11, 7, 10, 30)); // Monday 10:30
  search.current = {};
  me.current = { kind: "user", role: "student" };
  structureApi.listBuildings.mockResolvedValue([{ id: MAIN, name: "Главный корпус" }]);
  structureApi.listRooms.mockResolvedValue(rooms);
  structureApi.listFloorPlans.mockResolvedValue([]);
  bookingsApi.day.mockImplementation((date: string) => Promise.resolve(dayOf(date, null)));
  bookingsApi.slots.mockResolvedValue(SLOTS);
  structureApi.listTerms.mockResolvedValue([
    {
      id: "t1",
      code: "T",
      name: "Осень",
      starts_on: "2026-09-01",
      ends_on: "2026-12-31",
      weeks: 18,
      week: { number: 15, parity: "odd" },
    },
  ]);
  const slot = { weekday: 1, starts_at: "10:00", ends_at: "11:20", week_parity: "all" };
  structureApi.listRoomOccupancy.mockResolvedValue([
    { ...slot, room_id: "r201", lesson_type: "practice" },
    // Another group's lecture: not in this person's lessons, but the room is taken.
    { ...slot, room_id: "r202", lesson_type: "lecture" },
  ]);
  structureApi.listLessons.mockResolvedValue([
    {
      id: "l1",
      term: { id: "t1", code: "T" },
      lesson_type: "practice",
      group: { id: "g1", code: "SE-24-1" },
      subject: { id: "s1", code: "ALG", name: "Алгоритмы" },
      teacher: { id: "p1", full_name: "Абенов Ерлан Маратович" },
      room: { id: "r201", name: "201", building_id: MAIN, building_name: "Главный корпус" },
      weekday: 1,
      starts_at: "10:00",
      ends_at: "11:20",
      week_parity: "all",
    },
  ]);
});

const SLOTS = [
  { number: 1, starts_at: "10:00", ends_at: "11:20" },
  { number: 2, starts_at: "17:00", ends_at: "18:20" },
  { number: 3, starts_at: "18:30", ends_at: "19:50" },
];

/** Room 201 tomorrow: a class, a free pair, and a pair booked by a teacher. */
function dayOf(date: string, by: string | null) {
  return {
    date,
    slots: SLOTS,
    rooms: [
      {
        room_id: "r201",
        building_id: MAIN,
        name: "201",
        capacity: 30,
        cells: [
          { slot: 1, state: "lesson", booking: null },
          { slot: 2, state: "free", booking: null },
          {
            slot: 3,
            state: "booking",
            booking: { id: "bk1", mine: false, by, purpose: by ? "Кафедра" : null },
          },
        ],
      },
    ],
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("CampusMap", () => {
  it("opens the floor of the room from the link, with its status from the timetable", async () => {
    search.current = { room: "r201" };
    renderWithProviders(<CampusMap />);
    expect(await screen.findByText("Алгоритмы")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Аудитория 201" })).toBeTruthy();
    expect(screen.getByText("Сейчас")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /^Аудитория, 201, Занята до 11:20/, pressed: true }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Аудитория, 101/ })).toBeNull();
  });

  it("draws the floor from room numbers when a building has no stored plan yet (B6)", async () => {
    structureApi.listFloorPlans.mockRejectedValue(new Error("not built on this server"));
    renderWithProviders(<CampusMap />);
    expect(await screen.findByRole("button", { name: /Аудитория, 101/ })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a room taken by another group as busy, without saying whose class it is", async () => {
    search.current = { room: "r202" };
    renderWithProviders(<CampusMap />);
    expect(await screen.findByText("Другая группа")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /^Аудитория, 202, Занята до 11:20/, pressed: true }),
    ).toBeTruthy();
    expect(screen.queryByText("Алгоритмы")).toBeNull();
  });

  it("shows the rooms at another time of the day, and goes back to now", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    search.current = { room: "r201" };
    renderWithProviders(<CampusMap />);
    fireEvent.change(await screen.findByRole("slider", { name: "Время дня на плане" }), {
      target: { value: String(15 * 60) },
    });
    // Free, and until 18:30: the booking later today, the same as a lesson would show.
    expect(
      await screen.findByRole("button", { name: "Аудитория, 201, Свободна до 18:30" }),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /к сейчас/ }));
    expect(screen.getByRole("button", { name: /^Аудитория, 201, Занята до 11:20/ })).toBeTruthy();
  });

  it("fetches today's bookings for the visible building, to paint the plates", async () => {
    renderWithProviders(<CampusMap />);
    await screen.findByRole("button", { name: /^101/ });
    await vi.waitFor(() => expect(bookingsApi.day).toHaveBeenCalledWith("2026-12-07", MAIN));
  });

  it("shows a room with an active booking as busy, even without a lesson there", async () => {
    // The default mock's booking sits on pair 3 (18:30–19:50), with no lesson at that
    // time: the plate must still read busy, from the booking alone.
    search.current = { room: "r201" };
    renderWithProviders(<CampusMap />);
    fireEvent.change(await screen.findByRole("slider", { name: "Время дня на плане" }), {
      target: { value: String(19 * 60) },
    });
    expect(
      await screen.findByRole("button", {
        name: "Аудитория, 201, Занята до 19:50",
        pressed: true,
      }),
    ).toBeTruthy();
  });

  it("finds a room by number and selects it", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CampusMap />);
    await user.type(await screen.findByLabelText("Номер аудитории"), "202");
    await user.click(screen.getByRole("button", { name: /Аудитория 202/ }));
    expect(navigate).toHaveBeenCalledWith({ to: "/map", search: { room: "r202" }, replace: true });
  });

  it("says so when no room matches", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CampusMap />);
    await user.type(await screen.findByLabelText("Номер аудитории"), "999");
    expect(screen.getByText("Такой аудитории нет")).toBeTruthy();
  });

  it("switches floors", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CampusMap />);
    await screen.findByRole("button", { name: /Аудитория, 101/ });
    await user.click(screen.getByRole("button", { name: "Этаж 2" }));
    expect(screen.getByRole("button", { name: /Аудитория, 201/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Аудитория, 101/ })).toBeNull();
  });

  it("walks the floor's rooms with arrow keys and opens one with Enter", async () => {
    search.current = { room: "r201" };
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CampusMap />);
    const room201 = await screen.findByRole("button", { name: /Аудитория, 201/, pressed: true });
    room201.focus();
    // Floor 2 has two rooms: 201 above the corridor, 202 below it.
    await user.keyboard("{ArrowDown}");
    const room202 = screen.getByRole("button", { name: /Аудитория, 202/ });
    expect(document.activeElement).toBe(room202);
    await user.keyboard("{Enter}");
    expect(navigate).toHaveBeenLastCalledWith({
      to: "/map",
      search: { room: "r202" },
      replace: true,
    });
  });

  it("closes the room card with its button", async () => {
    search.current = { room: "r201" };
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CampusMap />);
    await user.click(await screen.findByRole("button", { name: "Закрыть карточку" }));
    expect(navigate).toHaveBeenLastCalledWith({ to: "/map", search: {}, replace: true });
  });

  it("offers the editor to the university admin only", async () => {
    renderWithProviders(<CampusMap />);
    await screen.findByRole("button", { name: /Аудитория, 101/ });
    expect(screen.queryByRole("link", { name: "Редактировать план" })).toBeNull();
  });

  it("links the admin to the editor", async () => {
    me.current = { kind: "user", role: "university_admin" };
    renderWithProviders(<CampusMap />);
    expect(await screen.findByRole("link", { name: "Редактировать план" })).toBeTruthy();
  });

  it("lets a teacher book a free pair with a purpose", async () => {
    me.current = { kind: "user", role: "teacher" };
    search.current = { room: "r201" };
    bookingsApi.day.mockImplementation((date: string) => Promise.resolve(dayOf(date, "Абенов Е.")));
    bookingsApi.book.mockResolvedValue({});
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CampusMap />);
    await user.click(await screen.findByRole("button", { name: "Завтра" }));
    expect(bookingsApi.day).toHaveBeenLastCalledWith("2026-12-08", MAIN);
    expect(await screen.findByText("Бронь: Абенов Е.")).toBeTruthy();
    expect(screen.getByText("Кафедра")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Забронировать 2 пару, 17:00–18:20" }));
    await user.type(screen.getByLabelText(/Зачем/), "Консультация");
    await user.click(screen.getByRole("button", { name: "Забронировать 2 пару, 17:00–18:20" }));
    expect(bookingsApi.book).toHaveBeenCalledWith({
      room_id: "r201",
      date: "2026-12-08",
      slot: 2,
      purpose: "Консультация",
    });
    await vi.waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Аудитория 201 ваша: 08.12, 17:00–18:20"),
    );
    // The day is fetched again, so the pair shows as booked. The refetch is
    // async after the mutation settles, so wait for it instead of racing it.
    // One extra call is the map's own fetch of today's bookings, to paint the plates.
    await vi.waitFor(() => expect(bookingsApi.day).toHaveBeenCalledTimes(4));
  });

  it("says why a booking failed, under its pair", async () => {
    me.current = { kind: "user", role: "curator" };
    search.current = { room: "r201" };
    bookingsApi.day.mockImplementation((date: string) => Promise.resolve(dayOf(date, "Абенов Е.")));
    const { ApiError } = await import("@nova/api-client");
    bookingsApi.book.mockRejectedValue(new ApiError(409, "taken", "slot_taken"));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CampusMap />);
    await user.click(await screen.findByRole("button", { name: "Завтра" }));
    await user.click(
      await screen.findByRole("button", { name: "Забронировать 2 пару, 17:00–18:20" }),
    );
    await user.click(screen.getByRole("button", { name: "Забронировать 2 пару, 17:00–18:20" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Эту пару уже заняли, выберите другую",
    );
  });

  it("shows a student that a pair is taken, not by whom, and offers no booking", async () => {
    search.current = { room: "r201" };
    bookingsApi.day.mockImplementation((date: string) => Promise.resolve(dayOf(date, null)));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CampusMap />);
    await user.click(await screen.findByRole("button", { name: "Завтра" }));
    expect(await screen.findByText("Занято")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Забронировать/ })).toBeNull();
  });

  it("finds a free room by seats and opens it with the pair ready to book (DF10)", async () => {
    // A fixed instant, not `beforeEach`'s local wall-clock components: the finder reads
    // `campusTime.ts`, which shifts the real instant by the campus's own UTC+5, so a
    // machine-local "10:30" lands on a different campus minute on a non-UTC+5 runner.
    vi.setSystemTime(new Date("2026-12-07T05:30:00Z")); // Monday 10:30 in Kazakhstan (UTC+5)
    me.current = { kind: "user", role: "teacher" };
    bookingsApi.free.mockResolvedValue([
      { room_id: "r201", building_id: MAIN, name: "201", capacity: 30 },
    ]);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CampusMap />);
    const open = await screen.findByRole("button", { name: "Подобрать аудиторию" });
    expect(open.getAttribute("aria-expanded")).toBe("false");
    await user.click(open);
    expect(open.getAttribute("aria-expanded")).toBe("true");
    await user.type(screen.getByLabelText(/Сколько человек/), "25");
    const pair = await screen.findByRole("combobox", { name: /Пара/ });
    // At 10:30 the first pair is still on, so it is the one offered.
    expect((pair as HTMLSelectElement).value).toBe("1");
    await user.selectOptions(pair, "2");
    await user.click(screen.getByRole("button", { name: "Найти" }));
    expect(bookingsApi.free).toHaveBeenCalledWith({ date: "2026-12-07", slot: 2, seats: 25 });
    const room = await screen.findByRole("button", { name: "Открыть аудиторию 201, мест: 30" });
    search.current = { room: "r201" };
    await user.click(room);
    expect(navigate).toHaveBeenLastCalledWith({
      to: "/map",
      search: { room: "r201" },
      replace: true,
    });
    // The room opens on that day with the second pair's form already there.
    expect(await screen.findByLabelText(/Зачем/)).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "Забронировать 2 пару, 17:00–18:20" })
        .getAttribute("type"),
    ).toBe("submit");
  });

  it("asks for a head count before searching, and says when nothing fits", async () => {
    me.current = { kind: "user", role: "curator" };
    bookingsApi.free.mockResolvedValue([]);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<CampusMap />);
    await user.click(await screen.findByRole("button", { name: "Подобрать аудиторию" }));
    await screen.findByRole("combobox", { name: /Пара/ });
    await user.click(screen.getByRole("button", { name: "Найти" }));
    expect(await screen.findByText("Укажите от 1 до 2000 человек")).toBeTruthy();
    expect(bookingsApi.free).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText(/Сколько человек/), "300");
    await user.click(screen.getByRole("button", { name: "Найти" }));
    expect(
      await screen.findByText(
        "Свободных аудиторий на 300 чел. нет. Попробуйте другую пару или день",
      ),
    ).toBeTruthy();
  });

  it("offers students no room finder", async () => {
    renderWithProviders(<CampusMap />);
    await screen.findByRole("button", { name: /^101/ });
    expect(screen.queryByRole("button", { name: "Подобрать аудиторию" })).toBeNull();
  });
});
