import { fireEvent, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { CampusMap } from "./CampusMap";

const { structureApi, navigate, search, me } = vi.hoisted(() => ({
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
vi.mock("../../lib/authStore", () => ({ structureApi }));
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
    expect(screen.getByRole("button", { name: "Аудитория, 201, Свободна" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /к сейчас/ }));
    expect(screen.getByRole("button", { name: /^Аудитория, 201, Занята до 11:20/ })).toBeTruthy();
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
});
