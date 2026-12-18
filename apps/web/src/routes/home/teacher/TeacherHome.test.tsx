import { screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { resetHomeEntrance } from "../entrance";
import TeacherHome from "./TeacherHome";

const api = vi.hoisted(() => ({
  structureApi: {
    listTerms: vi.fn(),
    listLessons: vi.fn(),
    listMembers: vi.fn(),
  },
  ratingsApi: { departments: vi.fn() },
  gradesApi: { list: vi.fn() },
}));
vi.mock("../../../lib/authStore", () => ({
  structureApi: api.structureApi,
  gradesApi: api.gradesApi,
  authApi: {},
  studentsApi: {},
  profilesApi: {},
  ratingsApi: api.ratingsApi,
  forecastApi: {},
  getSnapshot: () => ({ status: "signed-in" }),
  subscribe: () => () => {},
}));
vi.mock("../../../lib/useAuth", () => ({
  useAuth: () => ({ status: "signed-in", me: { id: "p1", kind: "user", role: "teacher" } }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    children,
    to,
    search,
    ...rest
  }: {
    children: ReactNode;
    to: string;
    search?: Record<string, string>;
    "aria-label"?: string;
  }) => (
    <a
      href={search ? `${to}?${new URLSearchParams(search).toString()}` : to}
      aria-label={rest["aria-label"]}
    >
      {children}
    </a>
  ),
}));

const room = { id: "r201", name: "201", building_id: "b1", building_name: "Главный корпус" };
function lesson(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    term: { id: "t1", code: "F" },
    lesson_type: "practice",
    group: { id: "g1", code: "SE-24-1" },
    subject: { id: "s1", code: "ALG", name: "Алгоритмы" },
    teacher: { id: "p1", full_name: "Абенов Ерлан Маратович" },
    room,
    weekday: 1,
    starts_at: "10:00",
    ends_at: "11:20",
    week_parity: "all",
    ...over,
  };
}

function setup(lessons: unknown[]) {
  api.structureApi.listTerms.mockResolvedValue([
    {
      id: "t1",
      code: "F",
      name: "Осенний семестр",
      starts_on: "2026-09-01",
      ends_on: "2026-12-31",
      weeks: 18,
      week: { number: 15, parity: "odd" },
    },
  ]);
  api.structureApi.listLessons.mockResolvedValue(lessons);
  api.structureApi.listMembers.mockResolvedValue([
    { id: "s1", full_name: "Студент Один", login: null },
    { id: "s2", full_name: "Студент Два", login: null },
  ]);
  api.ratingsApi.departments.mockResolvedValue([
    {
      department: { code: "SE", name: "Кафедра программной инженерии" },
      student_id: "s9",
      full_name: "Студент Девять",
      group_code: "SE-23-1",
      average: 94.3,
      photo: null,
    },
  ]);
}

async function block(title: string): Promise<HTMLElement> {
  const section = (await screen.findByRole("heading", { name: title })).closest("section");
  if (!section) throw new Error(`no block ${title}`);
  return section;
}

beforeEach(() => {
  resetHomeEntrance();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 11, 7, 10, 30)); // Monday 10:30
});
afterEach(() => vi.useRealTimers());

describe("TeacherHome", () => {
  it("shows the lesson that is on, today's timeline and the load", async () => {
    setup([lesson("a"), lesson("b", { starts_at: "13:00", ends_at: "14:20" })]);
    api.gradesApi.list.mockResolvedValue([]);
    renderWithProviders(<TeacherHome />);

    const next = await block("Следующая пара");
    expect(await within(next).findByText("Идёт, ещё 50 мин")).toBeTruthy();
    // The lesson is on today, so the journal opens on its date.
    expect(within(next).getByRole("link", { name: "Открыть журнал" }).getAttribute("href")).toMatch(
      /^\/grades\?group=g1&subject=s1&term=t1&date=\d{4}-\d{2}-\d{2}$/,
    );
    expect(within(next).getByRole("link", { name: "Показать на карте" }).getAttribute("href")).toBe(
      "/map?room=r201",
    );

    const timeline = await block("Сегодня по часам");
    expect(await within(timeline).findAllByText("Алгоритмы")).toHaveLength(2);
    expect(within(timeline).getByText("сейчас")).toBeTruthy();

    const best = await block("Лучший студент кафедры");
    expect(await within(best).findByRole("link", { name: "Студент Девять" })).toBeTruthy();
    expect(best.textContent).toContain("94,3");
    expect(api.ratingsApi.departments).toHaveBeenCalledWith("t1");

    const stats = await block("Моя нагрузка");
    expect(await within(stats).findByText("Студентов")).toBeTruthy();
    expect(within(stats).getByRole("link").getAttribute("href")).toBe("/students");
  });

  it("lists journals with empty cells and links to the journal", async () => {
    setup([lesson("a")]);
    api.gradesApi.list.mockResolvedValue([]);
    renderWithProviders(<TeacherHome />);
    const gaps = await block("Журналы с пропусками");
    const link = await within(gaps).findByRole("link", {
      name: /SE-24-1, Алгоритмы.*Дней без оценок: \d+/,
    });
    expect(link.getAttribute("href")).toMatch(
      /^\/grades\?group=g1&subject=s1&date=\d{4}-\d{2}-\d{2}$/,
    );
  });

  it("says every journal is filled when no cell is empty", async () => {
    // The only lesson is on Tuesdays and the term started today: nothing is past yet.
    setup([lesson("a", { weekday: 2 })]);
    api.structureApi.listTerms.mockResolvedValue([
      {
        id: "t1",
        code: "F",
        name: "Осенний семестр",
        starts_on: "2026-12-07",
        ends_on: "2026-12-31",
        weeks: 4,
        week: { number: 1, parity: "odd" },
      },
    ]);
    api.gradesApi.list.mockResolvedValue([]);
    renderWithProviders(<TeacherHome />);
    expect(await screen.findByText("Все журналы заполнены")).toBeTruthy();
  });

  it("shows empty states with a schedule link when there are no lessons today", async () => {
    setup([lesson("a", { weekday: 3 })]);
    api.gradesApi.list.mockResolvedValue([]);
    renderWithProviders(<TeacherHome />);
    expect(await screen.findByText("Сегодня пар нет")).toBeTruthy();
    // The next lesson is the one on Wednesday.
    const next = await block("Следующая пара");
    expect(await within(next).findByText(/Среда|среда/)).toBeTruthy();
  });

  it("offers a retry when a block fails", async () => {
    api.structureApi.listTerms.mockRejectedValue(new Error("down"));
    renderWithProviders(<TeacherHome />);
    expect(await screen.findAllByRole("button", { name: /Повторить/ })).not.toHaveLength(0);
  });
});
