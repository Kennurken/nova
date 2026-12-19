import { act, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLocale } from "../../lib/i18n";
import { renderWithProviders } from "../../test/render";
import { Schedule, shortName } from "./Schedule";

const { structureApi, bookingsApi } = vi.hoisted(() => ({
  structureApi: { listTerms: vi.fn(), listLessons: vi.fn(), listRooms: vi.fn() },
  bookingsApi: { mine: vi.fn() },
}));
vi.mock("../../lib/authStore", () => ({ structureApi, bookingsApi }));
const auth = vi.hoisted(() => ({ me: null as null | Record<string, unknown> }));
vi.mock("../../lib/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...props }: { children: ReactNode; "aria-label"?: string }) => (
    <a href="/map" aria-label={props["aria-label"]}>
      {children}
    </a>
  ),
}));

const room = { id: "r1", name: "201", building_id: "b1", building_name: "Главный корпус" };
function lesson(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    term: { id: "t1", code: "2026-FALL" },
    lesson_type: "practice",
    group: { id: "g1", code: "SE-24-1" },
    subject: { id: "s1", code: "ALG", name: "Алгоритмы и структуры данных" },
    teacher: { id: "p1", full_name: "Абенов Ерлан Маратович" },
    room,
    weekday: 1,
    starts_at: "10:00",
    ends_at: "11:20",
    week_parity: "all",
    ...over,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 11, 7, 10, 30)); // Monday, week 15 (odd), 10:30
  structureApi.listTerms.mockResolvedValue([
    {
      id: "t1",
      code: "2026-FALL",
      name: "Осенний семестр 2026",
      starts_on: "2026-09-01",
      ends_on: "2026-12-31",
      weeks: 18,
      week: { number: 15, parity: "odd" },
    },
  ]);
  structureApi.listLessons.mockResolvedValue([
    lesson("now"),
    lesson("next", {
      starts_at: "11:40",
      ends_at: "13:00",
      subject: { id: "s4", code: "OS", name: "Операционные системы" },
    }),
    lesson("odd", {
      weekday: 2,
      week_parity: "odd",
      subject: { id: "s2", code: "DB", name: "Базы данных" },
    }),
    lesson("even", {
      weekday: 3,
      week_parity: "even",
      subject: { id: "s3", code: "WEB", name: "Веб" },
    }),
  ]);
  bookingsApi.mine.mockResolvedValue([]);
  structureApi.listRooms.mockResolvedValue([room]);
});

afterEach(() => {
  vi.useRealTimers();
  auth.me = null;
});

describe("Schedule", () => {
  it("shows the week's number and parity, and only lessons of that parity", async () => {
    renderWithProviders(<Schedule />);
    expect(await screen.findByText("Неделя 15, нечётная")).toBeTruthy();
    expect(screen.getByText("Базы данных")).toBeTruthy();
    expect(screen.queryByText("Веб")).toBeNull();
  });

  it("marks the class on now and links its room to the map", async () => {
    renderWithProviders(<Schedule />);
    expect(await screen.findByText("Идёт, до 11:20")).toBeTruthy();
    // The plate is the link: its name is the room and the visible "на карте".
    expect(screen.getAllByRole("link", { name: "Аудитория 201 на карте" }).length).toBeGreaterThan(
      0,
    );
  });

  it("shows how much of the class on now has passed, on the same clock", async () => {
    renderWithProviders(<Schedule />);
    // 10:30 in a class from 10:00 to 11:20: 30 of 80 minutes.
    expect(await screen.findByText("Осталось 50 мин")).toBeTruthy();
    expect(screen.getByTestId("lesson-progress").style.transform).toBe("scaleX(0.375)");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60_000);
    });
    expect(screen.getByText("Осталось 40 мин")).toBeTruthy();
    expect(screen.getByTestId("lesson-progress").style.transform).toBe("scaleX(0.5)");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(45 * 60_000);
    });
    // 11:25, the break: nothing is on, so there is nothing to fill.
    expect(screen.queryByTestId("lesson-progress")).toBeNull();
  });

  it("counts down to the next class and ticks on the minute", async () => {
    renderWithProviders(<Schedule />);
    expect(await screen.findByText("Через 1 ч 10 мин")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60 * 60_000);
    });
    // 11:30: the first class is over, the next one starts in ten minutes.
    expect(screen.getByText("Через 10 мин")).toBeTruthy();
    expect(screen.queryByText("Идёт, до 11:20")).toBeNull();
  });

  it("marks today in its column, not with a second blue frame", async () => {
    renderWithProviders(<Schedule />);
    await screen.findByText("Идёт, до 11:20");
    const today = document.querySelector('[aria-current="date"]');
    expect(today?.textContent).toContain("сегодня");
    expect(screen.getByRole("list", { name: "Дни недели" })).toBeTruthy();
  });

  it("loads the names again in a new language and keeps the chosen week", async () => {
    let switchTo: ((locale: "en") => void) | undefined;
    function Switcher() {
      switchTo = useLocale().setLocale;
      return null;
    }
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(
      <>
        <Switcher />
        <Schedule />
      </>,
    );
    await screen.findByText("Неделя 15, нечётная");
    await user.click(screen.getByRole("button", { name: "Следующая неделя" }));
    const calls = structureApi.listLessons.mock.calls.length;
    act(() => switchTo?.("en"));
    expect(await screen.findByText("Week 16, even")).toBeTruthy();
    await vi.waitFor(() =>
      expect(structureApi.listLessons.mock.calls.length).toBeGreaterThan(calls),
    );
    expect(screen.getByText("Week 16, even")).toBeTruthy();
  });

  it("moves to the next week, where the even-week class appears", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<Schedule />);
    await screen.findByText("Неделя 15, нечётная");
    await user.click(screen.getByRole("button", { name: "Следующая неделя" }));
    expect(screen.getByText("Неделя 16, чётная")).toBeTruthy();
    expect(screen.getByText("Веб")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Текущая неделя" })).toBeTruthy();
  });
});

describe("Schedule: a teacher", () => {
  it("doesn't repeat the teacher's own name on their classes", async () => {
    auth.me = { id: "p1", kind: "user", role: "teacher" };
    renderWithProviders(<Schedule />);
    await screen.findByText("Идёт, до 11:20");
    expect(screen.queryByText("Абенов Е. М.")).toBeNull();
    auth.me = null;
  });

  it("a student sees who teaches", async () => {
    renderWithProviders(<Schedule />);
    await screen.findByText("Идёт, до 11:20");
    expect(screen.getAllByText("Абенов Е. М.").length).toBeGreaterThan(0);
  });
});

describe("Schedule: my bookings", () => {
  it("shows a booker's active bookings with a link to the room", async () => {
    auth.me = { id: "p1", kind: "user", role: "teacher" };
    bookingsApi.mine.mockResolvedValue([
      {
        id: "bk1",
        room_id: "r1",
        date: "2026-12-09",
        slot: 2,
        starts_at: "17:00",
        ends_at: "18:20",
        purpose: "Консультация",
        by: "Абенов Е.",
        mine: true,
      },
    ]);
    renderWithProviders(<Schedule />);
    expect(await screen.findByText("Мои брони")).toBeTruthy();
    expect(screen.getByText("Консультация")).toBeTruthy();
    expect(screen.getByText("17:00–18:20")).toBeTruthy();
    // The teacher's own lesson today is in the same room, so the plate's name repeats:
    // the booking adds one more link to it, on top of the lesson's.
    expect(screen.getAllByRole("link", { name: "Аудитория 201 на карте" }).length).toBeGreaterThan(
      1,
    );
  });

  it("shows nothing for a booker with no active booking", async () => {
    auth.me = { id: "p1", kind: "user", role: "teacher" };
    renderWithProviders(<Schedule />);
    await screen.findByText("Идёт, до 11:20");
    expect(screen.queryByText("Мои брони")).toBeNull();
  });

  it("never asks a student for bookings, who can't make any", async () => {
    renderWithProviders(<Schedule />);
    await screen.findByText("Идёт, до 11:20");
    expect(bookingsApi.mine).not.toHaveBeenCalled();
    expect(screen.queryByText("Мои брони")).toBeNull();
  });
});

describe("shortName", () => {
  it("keeps the surname and initials", () => {
    expect(shortName("Абенов Ерлан Маратович")).toBe("Абенов Е. М.");
    expect(shortName("Ким")).toBe("Ким");
  });
});

describe("Schedule: deep links", () => {
  it("opens the linked week of the linked group", async () => {
    renderWithProviders(<Schedule initial={{ group: "g1", week: 16 }} />);
    expect(await screen.findByText("Неделя 16, чётная")).toBeTruthy();
    expect(screen.getByText("Веб")).toBeTruthy();
  });

  it("ignores a week past the end of the term and an unknown group", async () => {
    renderWithProviders(<Schedule initial={{ group: "nope", week: 99 }} />);
    expect(await screen.findByText("Неделя 15, нечётная")).toBeTruthy();
    expect(screen.getByText("SE-24-1")).toBeTruthy();
  });

  it("writes group and week back when the week changes", async () => {
    const onSelectionChange = vi.fn();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderWithProviders(<Schedule onSelectionChange={onSelectionChange} />);
    await screen.findByText("Неделя 15, нечётная");
    await vi.waitFor(() => expect(onSelectionChange).toHaveBeenLastCalledWith({ group: "g1" }));
    await user.click(screen.getByRole("button", { name: "Следующая неделя" }));
    await vi.waitFor(() =>
      expect(onSelectionChange).toHaveBeenLastCalledWith({ group: "g1", week: 16 }),
    );
  });
});
