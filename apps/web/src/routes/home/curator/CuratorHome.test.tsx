import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { screen, within } from "@testing-library/react";
import type * as HomeLoad from "../useHomeLoad";
import type { GradeOut, LessonOut, TermOut } from "@nova/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { resetHomeEntrance } from "../entrance";
import CuratorHome from "./CuratorHome";
import { courseOf, planDay, relativeTime } from "./data";

const { structureApi, gradesApi, studentsApi, useToday } = vi.hoisted(() => ({
  structureApi: {
    listGroups: vi.fn(),
    listTerms: vi.fn(),
    listLessons: vi.fn(),
    listSubjects: vi.fn(),
  },
  gradesApi: { list: vi.fn(), history: vi.fn() },
  studentsApi: { search: vi.fn() },
  useToday: vi.fn(),
}));
vi.mock("../../../lib/authStore", () => ({
  authApi: {},
  structureApi,
  gradesApi,
  studentsApi,
  profilesApi: {},
  // SignalsBlock (DF9) is covered by its own test file; kept quiet and empty here.
  ratingsApi: { signals: vi.fn().mockResolvedValue({ entries: [] }) },
  forecastApi: {},
  getSnapshot: () => ({ status: "signed-in", me: null }),
  subscribe: () => () => undefined,
}));
vi.mock("../../../lib/useAuth", () => ({
  useAuth: () => ({ status: "signed-in", me: { id: "me", session_id: "s", role: "curator" } }),
}));
vi.mock("../useHomeLoad", async () => ({
  ...(await vi.importActual<typeof HomeLoad>("../useHomeLoad")),
  useToday,
}));
// Tuesday 2026-12-08, 09:00.
const TODAY = { iso: "2026-12-08", nowMinutes: 9 * 60 };

const TERM: TermOut = {
  id: "t1",
  code: "2026-fall",
  name: "Осенний семестр 2026",
  starts_on: "2026-09-01",
  ends_on: "2026-12-31",
  weeks: 18,
  week: { number: 15, parity: "odd" },
};
const GROUP = {
  id: "g1",
  code: "SE-24-1",
  department_id: "d",
  curator: { id: "me", full_name: "Я" },
};
const OTHER = {
  id: "g2",
  code: "SE-24-9",
  department_id: "d",
  curator: { id: "x", full_name: "Он" },
};

function lesson(over: Partial<LessonOut> = {}): LessonOut {
  return {
    id: "l1",
    term: { id: "t1", code: "x" },
    lesson_type: "lecture",
    group: { id: "g1", code: "SE-24-1" },
    subject: { id: "s1", code: "ALG", name: "Алгоритмы" },
    teacher: { id: "p", full_name: "Абенов Ерлан" },
    room: { id: "r", name: "204", building_id: "b", building_name: "Главный" },
    weekday: 2,
    starts_at: "08:30",
    ends_at: "09:50",
    week_parity: "all",
    ...over,
  };
}

function grade(id: string, student: string, points: number, updated: string): GradeOut {
  return {
    id,
    student_id: student,
    group_id: "g1",
    term_id: "t1",
    subject_id: "s1",
    kind: "class",
    lesson_id: "l1",
    held_on: "2026-12-07",
    points,
    updated_at: updated,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.scrollTo = vi.fn();
  resetHomeEntrance();
  useToday.mockReturnValue(TODAY);
  structureApi.listGroups.mockResolvedValue([GROUP, OTHER]);
  structureApi.listTerms.mockResolvedValue([TERM]);
  structureApi.listLessons.mockResolvedValue([
    lesson(),
    lesson({ id: "l2", group: { id: "g2", code: "SE-24-9" } }),
  ]);
  structureApi.listSubjects.mockResolvedValue([
    { id: "s1", code: "ALG", name: "Алгоритмы", department_id: "d" },
  ]);
  studentsApi.search.mockResolvedValue([
    { id: "a", full_name: "Ахметов Алихан", login: "a", group_id: "g1", group_code: "SE-24-1" },
    { id: "b", full_name: "Исаев Максим", login: "b", group_id: "g1", group_code: "SE-24-1" },
  ]);
  gradesApi.list.mockResolvedValue([
    grade("1", "a", 60, "2026-12-07T10:00:00Z"),
    grade("2", "b", 80, "2026-12-07T11:00:00Z"),
  ]);
  gradesApi.history.mockImplementation((id: string) =>
    Promise.resolve({
      grade: {},
      intact: true,
      events:
        id === "2"
          ? [
              { seq: 1, actor_name: "Абенов Ерлан", old_points: null, new_points: 70 },
              { seq: 2, actor_name: "Абенов Ерлан", old_points: 70, new_points: 80 },
            ]
          : [{ seq: 1, actor_name: "Абенов Ерлан", old_points: null, new_points: 60 }],
    }),
  );
});

/** The blocks use router links, so they render inside a tiny in-memory router. */
function renderHome() {
  const root = createRootRoute();
  const home = createRoute({ getParentRoute: () => root, path: "/", component: CuratorHome });
  const others = ["/grades", "/students", "/schedule"].map((path) =>
    createRoute({ getParentRoute: () => root, path }),
  );
  const router = createRouter({
    routeTree: root.addChildren([home, ...others]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return renderWithProviders(<RouterProvider router={router} />);
}

describe("CuratorHome", () => {
  it("shows the lessons of my groups only, with the current one marked", async () => {
    renderHome();
    const hero = (await screen.findByRole("heading", { name: "Сегодня в моих группах" })).closest(
      "section",
    );
    expect(hero).toBeTruthy();
    expect(await within(hero as HTMLElement).findByText("Алгоритмы")).toBeTruthy();
    expect(within(hero as HTMLElement).getByText("Идёт сейчас")).toBeTruthy();
    expect(within(hero as HTMLElement).queryByText("SE-24-9")).toBeNull();
    expect(structureApi.listLessons).toHaveBeenCalledWith({ term_id: "t1" });
  });

  it("shows a card per curated group with its numbers and links", async () => {
    renderHome();
    const card = (await screen.findByRole("heading", { level: 3, name: "SE-24-1" })).closest(
      "li",
    ) as HTMLElement;
    expect(within(card).getAllByText("2").length).toBeGreaterThan(0);
    expect(within(card).getAllByText("70,0").length).toBeGreaterThan(0);
    expect(
      within(card).getByRole("link", { name: "Журнал группы SE-24-1" }).getAttribute("href"),
    ).toBe("/grades?group=g1");
    expect(
      within(card).getByRole("link", { name: "Студенты группы SE-24-1" }).getAttribute("href"),
    ).toBe("/students?group=g1");
    expect(screen.queryByRole("heading", { level: 3, name: "SE-24-9" })).toBeNull();
  });

  it("lists the newest grade changes first and marks a corrected one", async () => {
    renderHome();
    const block = (
      await screen.findByRole("heading", { name: "Последние изменения оценок" })
    ).closest("section") as HTMLElement;
    const rows = await within(block).findAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0] as HTMLElement).getByText("Исаев Максим")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText("исправлено")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText("Было 70, стало 80")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText("Абенов Е.")).toBeTruthy();
    expect(within(rows[1] as HTMLElement).queryByText("исправлено")).toBeNull();
    expect(within(rows[1] as HTMLElement).getByText("1 оценка")).toBeTruthy();
    expect(
      within(rows[0] as HTMLElement)
        .getByRole("link")
        .getAttribute("href"),
    ).toMatch(/^\/grades\?group=g1&subject=\w+/);
  });

  it("shows a whole class entered together as one row with count, average and link", async () => {
    gradesApi.list.mockResolvedValue([
      grade("1", "a", 60, "2026-12-07T10:20:00Z"),
      grade("2", "b", 81, "2026-12-07T10:10:00Z"),
      grade("3", "a", 90, "2026-12-07T10:00:00Z"),
    ]);
    gradesApi.history.mockResolvedValue({
      grade: {},
      intact: true,
      events: [
        { seq: 1, actor_name: "Соколова Ирина Викторовна", old_points: null, new_points: 60 },
      ],
    });
    renderHome();
    const block = (
      await screen.findByRole("heading", { name: "Последние изменения оценок" })
    ).closest("section") as HTMLElement;
    const rows = await within(block).findAllByRole("listitem");
    expect(rows).toHaveLength(1);
    const row = rows[0] as HTMLElement;
    expect(within(row).getByText("3 оценки")).toBeTruthy();
    expect(within(row).getByText("Соколова И. В.")).toBeTruthy();
    expect(within(row).getByText("Средний балл 77,0")).toBeTruthy();
    expect(within(row).getByText(/Алгоритмы · SE-24-1 · Занятие 07\.12/)).toBeTruthy();
    expect(within(row).getByRole("link").getAttribute("href")).toBe(
      "/grades?group=g1&subject=s1&term=t1&date=2026-12-07",
    );
    expect(gradesApi.history).toHaveBeenCalledTimes(1);
  });

  it("shows the next day with classes when none are left today", async () => {
    useToday.mockReturnValue({ iso: "2026-12-08", nowMinutes: 20 * 60 });
    structureApi.listLessons.mockResolvedValue([lesson({ weekday: 3 })]);
    renderHome();
    expect(await screen.findByText(/Пар сегодня нет\. Ближайшие:/)).toBeTruthy();
    expect(screen.queryByText("Идёт сейчас")).toBeNull();
  });

  it("offers the schedule when there are no classes at all", async () => {
    structureApi.listLessons.mockResolvedValue([]);
    renderHome();
    expect(await screen.findByText("В ближайшие две недели пар нет")).toBeTruthy();
    const link = screen.getAllByRole("link", { name: "Открыть расписание" })[0];
    expect(link?.getAttribute("href")).toBe("/schedule");
  });

  it("shows empty states for a curator without groups", async () => {
    structureApi.listGroups.mockResolvedValue([OTHER]);
    renderHome();
    expect(await screen.findByText("За вами не закреплено групп")).toBeTruthy();
    expect(await screen.findByText("Оценок в ваших группах пока нет")).toBeTruthy();
  });

  it("shows an error with retry in the block that failed", async () => {
    gradesApi.list.mockRejectedValue(new Error("boom"));
    renderHome();
    expect((await screen.findAllByRole("button", { name: "Повторить" })).length).toBeGreaterThan(0);
    expect(await screen.findByText("Алгоритмы")).toBeTruthy();
  });
});

describe("curator data helpers", () => {
  it("derives the course from the group code and the term", () => {
    expect(courseOf("SE-24-1", { starts_on: "2026-09-01" })).toBe(3);
    expect(courseOf("SE-24-1", { starts_on: "2026-01-12" })).toBe(2);
    expect(courseOf("ABC", { starts_on: "2026-09-01" })).toBeNull();
  });

  it("plans the next day, skipping past lessons", () => {
    const plan = planDay([lesson({ weekday: 3 })], TERM, "2026-12-08", 600, new Set(["g1"]));
    expect(plan?.kind).toBe("none");
    expect(plan?.date).toBe("2026-12-09");
    expect(planDay([], TERM, "2026-12-08", 600, new Set(["g1"]))).toBeNull();
  });

  it("says how long ago in the interface language", () => {
    const now = Date.parse("2026-12-08T12:00:00Z");
    expect(relativeTime("2026-12-08T09:00:00Z", now, "en")).toBe("3 hours ago");
  });
});
