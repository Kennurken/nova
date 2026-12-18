import { screen, within } from "@testing-library/react";
import { ApiError } from "@nova/api-client";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { resetHomeEntrance } from "../entrance";
import { nextLesson } from "./lessons";
import { routePath } from "./NextLessonBlock";
import { termNumbers } from "./TermBlock";
import StudentHome from "./StudentHome";

const { api } = vi.hoisted(() => ({
  api: {
    structure: {
      listTerms: vi.fn(),
      listLessons: vi.fn(),
      listRoomOccupancy: vi.fn().mockResolvedValue([]),
      listRooms: vi.fn(),
      listSubjects: vi.fn(),
    },
    grades: { list: vi.fn(), history: vi.fn() },
    students: { me: vi.fn() },
  },
}));
vi.mock("../../../lib/authStore", () => ({
  authApi: {},
  structureApi: api.structure,
  gradesApi: api.grades,
  studentsApi: api.students,
  profilesApi: {},
  ratingsApi: {},
  forecastApi: {},
  getSnapshot: () => ({ status: "signed-in" }),
  subscribe: () => () => undefined,
}));
vi.mock("../../../lib/useAuth", () => ({
  useAuth: () => ({ status: "signed-in", me: { session_id: "s" } }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search,
    children,
    ...rest
  }: {
    to: string;
    search?: Record<string, string>;
    children: ReactNode;
    className?: string;
    "aria-label"?: string;
  }) => (
    <a href={search ? `${to}?${new URLSearchParams(search).toString()}` : to} {...rest}>
      {children}
    </a>
  ),
}));

const term = {
  id: "t1",
  code: "2026-FALL",
  name: "Осенний семестр 2026",
  starts_on: "2026-09-01",
  ends_on: "2026-12-31",
  weeks: 18,
  week: { number: 15, parity: "odd" },
};
const rooms = ["101", "102", "103", "104", "105", "106"].map((name) => ({
  id: `r${name}`,
  name,
  building_id: "b1",
}));
function lesson(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    term: { id: "t1", code: "2026-FALL" },
    lesson_type: "practice",
    group: { id: "g1", code: "SE-24-1" },
    subject: { id: "s1", code: "ALG", name: "Алгоритмы" },
    teacher: { id: "p1", full_name: "Абенов Ерлан Маратович" },
    room: { id: "r102", name: "102", building_id: "b1", building_name: "Главный корпус" },
    weekday: 1,
    starts_at: "10:00",
    ends_at: "11:20",
    week_parity: "all",
    ...over,
  };
}
const grade = (
  id: string,
  points: number,
  updated: string,
  over: Record<string, unknown> = {},
) => ({
  id,
  student_id: "st",
  group_id: "g1",
  term_id: "t1",
  subject_id: "s1",
  kind: "class",
  lesson_id: "l",
  held_on: "2026-12-04",
  points,
  updated_at: updated,
  ...over,
});
const event = (seq: number, oldP: number | null, newP: number) => ({
  seq,
  occurred_at: "2026-12-04T10:00:00Z",
  actor_id: "a",
  actor_name: "Абенов",
  actor_role: "teacher",
  old_points: oldP,
  new_points: newP,
  reason: null,
});

beforeEach(() => {
  resetHomeEntrance();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 11, 7, 10, 30)); // Monday 10:30, 10:00 lesson is on
  api.students.me.mockResolvedValue({
    group_id: "g1",
    group_code: "SE-24-1",
    course: 2,
    department: { code: "SE", name: "Кафедра программной инженерии" },
    faculty: { code: "IT", name: "Факультет информационных технологий" },
    curator_name: "Касымова Сауле Нурлановна",
  });
  api.structure.listTerms.mockResolvedValue([term]);
  api.structure.listRooms.mockResolvedValue(rooms);
  api.structure.listSubjects.mockResolvedValue([{ id: "s1", code: "ALG", name: "Алгоритмы" }]);
  api.structure.listLessons.mockResolvedValue([
    lesson("now"),
    lesson("later", {
      starts_at: "12:00",
      ends_at: "13:20",
      subject: { id: "s2", code: "DB", name: "Базы данных" },
      room: { id: "r105", name: "105", building_id: "b1", building_name: "Главный корпус" },
    }),
  ]);
  api.grades.list.mockResolvedValue([
    grade("g1", 80, "2026-12-04T10:00:00Z"),
    grade("g2", 40, "2026-12-05T10:00:00Z"),
    grade("g3", 63, "2026-12-03T10:00:00Z", { kind: "midterm1", held_on: null, lesson_id: null }),
  ]);
  api.grades.history.mockImplementation(async (id: string) => ({
    events: id === "g1" ? [event(1, null, 70), event(2, 70, 80)] : [event(1, null, 40)],
  }));
});
afterEach(() => vi.useRealTimers());

describe("StudentHome", () => {
  it("shows the lesson that is on now with the room and a map link", async () => {
    renderWithProviders(<StudentHome />);
    const hero = (await screen.findByRole("heading", { name: "Следующая пара на карте" })).closest(
      "section",
    ) as HTMLElement;
    expect(await within(hero).findByText("Алгоритмы")).toBeTruthy();
    expect(within(hero).getByText("идёт, ещё 50 мин")).toBeTruthy();
    const link = within(hero).getByRole("link", { name: "Открыть на карте" });
    expect(link.getAttribute("href")).toBe("/map?room=r102");
    expect(within(hero).getByRole("img", { name: /План 1 этажа/ })).toBeTruthy();
  });

  const studyBlock = async () =>
    (await screen.findByRole("heading", { name: "Моя учёба" })).closest("section") as HTMLElement;

  it("says where the student studies", async () => {
    renderWithProviders(<StudentHome />);
    const block = await studyBlock();
    expect(await within(block).findByText("Касымова Сауле Нурлановна")).toBeTruthy();
    const facts = within(block)
      .getAllByRole("definition")
      .map((node) => node.textContent);
    expect(facts).toEqual([
      "2",
      "SE-24-1",
      "Касымова Сауле Нурлановна",
      "Кафедра программной инженерии",
      "Факультет информационных технологий",
    ]);
  });

  it("leaves out the course and the curator while the university has not set them", async () => {
    const place = await api.students.me();
    api.students.me.mockResolvedValue({ ...place, course: null, curator_name: null });
    renderWithProviders(<StudentHome />);
    const block = await studyBlock();
    expect(await within(block).findByText("SE-24-1")).toBeTruthy();
    expect(within(block).queryByText("Курс")).toBeNull();
    expect(within(block).queryByText("Куратор")).toBeNull();
  });

  it("tells a student without a group what to expect, and an outage apart from it", async () => {
    api.students.me.mockRejectedValueOnce(new ApiError(404, "no group", "no_group"));
    const { unmount } = renderWithProviders(<StudentHome />);
    expect(await screen.findByText("Вас ещё не добавили в группу")).toBeTruthy();
    unmount();
    api.students.me.mockRejectedValueOnce(new ApiError(500, "down"));
    renderWithProviders(<StudentHome />);
    expect(await screen.findByText("Не удалось загрузить блок")).toBeTruthy();
  });

  it("lists recent grades newest first, marks a low score and a correction", async () => {
    renderWithProviders(<StudentHome />);
    const block = (await screen.findByRole("heading", { name: "Последние оценки" })).closest(
      "section",
    ) as HTMLElement;
    const rows = await within(block).findAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(within(rows[0] as HTMLElement).getByText("Низкий балл")).toBeTruthy();
    expect(within(block).getByText(/Исправлено, было 70/)).toBeTruthy();
    expect(within(block).getByRole("link", { name: "Открыть журнал" }).getAttribute("href")).toBe(
      "/grades",
    );
  });

  it("shows the term numbers and today's lessons", async () => {
    renderWithProviders(<StudentHome />);
    const term_ = (await screen.findByRole("heading", { name: "Этот семестр" })).closest(
      "section",
    ) as HTMLElement;
    expect(await within(term_).findByText("Рубежный контроль 1")).toBeTruthy();
    expect(within(term_).getByRole("img", { name: "Средний балл 61 из 100" })).toBeTruthy();
    const today = (await screen.findByRole("heading", { name: "Расписание на сегодня" })).closest(
      "section",
    ) as HTMLElement;
    expect(await within(today).findAllByRole("listitem")).toHaveLength(2);
    expect(within(today).getByText("Сейчас")).toBeTruthy();
    expect(within(today).getByRole("link", { name: "Аудитория 105" }).getAttribute("href")).toBe(
      "/map?room=r105",
    );
  });

  it("shows an empty state with an action when there are no lessons and no grades", async () => {
    api.structure.listLessons.mockResolvedValue([]);
    api.grades.list.mockResolvedValue([]);
    renderWithProviders(<StudentHome />);
    expect(await screen.findByText("Пар впереди нет")).toBeTruthy();
    expect(screen.getByText("Сегодня пар нет")).toBeTruthy();
    expect(screen.getByText("Оценок пока нет")).toBeTruthy();
    expect(screen.getByText("В этом семестре оценок нет")).toBeTruthy();
    const schedule = screen.getAllByRole("link", { name: "Открыть расписание" });
    expect(schedule[0]?.getAttribute("href")).toBe("/schedule");
  });

  it("lets one block fail and retry on its own", async () => {
    api.grades.list.mockRejectedValueOnce(new Error("down"));
    renderWithProviders(<StudentHome />);
    expect((await screen.findAllByText("Не удалось загрузить блок")).length).toBeGreaterThan(0);
    expect(await screen.findByText("Расписание на сегодня")).toBeTruthy();
  });
});

describe("nextLesson", () => {
  const l = (over: Record<string, unknown>) => lesson("x", over) as never;
  it("moves to the next day with lessons once today's are over", () => {
    const next = nextLesson([l({ weekday: 2, starts_at: "08:30" })], term, "2026-12-07", 18 * 60);
    expect(next).toMatchObject({ offset: 1, date: "2026-12-08", current: false });
  });
  it("is null when the term has no more lessons", () => {
    expect(nextLesson([l({ weekday: 1 })], term, "2026-12-30", 20 * 60)).toBeNull();
  });
});

describe("routePath and termNumbers", () => {
  it("ends at the door of a room on either side of the corridor", () => {
    expect(routePath(6, 1).d).toMatch(/^M \d+ \d+ H \d+ V \d+$/);
    expect(routePath(6, 4).d).not.toBe(routePath(6, 1).d);
  });
  it("averages every grade and counts only class grades", () => {
    expect(termNumbers([])).toBeNull();
    const rows = [grade("a", 50, "x"), grade("b", 70, "x", { kind: "midterm1" })] as never[];
    expect(termNumbers(rows)).toEqual({ average: 60, graded: 1, midterm1: 70 });
  });
});
