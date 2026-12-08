import { screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { Students } from "./Students";

const { studentsApi, structureApi, gradesApi } = vi.hoisted(() => ({
  studentsApi: { search: vi.fn(), get: vi.fn() },
  structureApi: {
    listGroups: vi.fn(),
    listSubjects: vi.fn(),
    listLessons: vi.fn(),
    listMembers: vi.fn(),
  },
  gradesApi: { list: vi.fn() },
}));
vi.mock("../../lib/authStore", () => ({ studentsApi, structureApi, gradesApi }));

beforeEach(() => {
  vi.clearAllMocks();
  structureApi.listGroups.mockResolvedValue([
    { id: "g1", code: "SE-24-1", department_id: "d1", curator: null },
  ]);
});

describe("Students", () => {
  it("shows the signed-in person's groups", async () => {
    renderWithProviders(<Students />);
    expect(await screen.findByText("SE-24-1")).toBeTruthy();
  });

  it("doesn't search until the query reaches the minimum length", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Students />);
    await user.type(screen.getByLabelText("Имя или логин"), "а");
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(studentsApi.search).not.toHaveBeenCalled();
  });

  it("searches and lists results, then shows an empty state for no matches", async () => {
    studentsApi.search.mockResolvedValue([
      {
        id: "s1",
        full_name: "Ахметов Алихан",
        login: "st.se241.01",
        group_id: "g1",
        group_code: "SE-24-1",
      },
    ]);
    const user = userEvent.setup();
    renderWithProviders(<Students />);
    await user.type(screen.getByLabelText("Имя или логин"), "алихан");

    expect(await screen.findByText("Ахметов Алихан")).toBeTruthy();
    expect(studentsApi.search).toHaveBeenCalledWith({ q: "алихан" });

    studentsApi.search.mockResolvedValue([]);
    await user.clear(screen.getByLabelText("Имя или логин"));
    await user.type(screen.getByLabelText("Имя или логин"), "zzz");
    expect(await screen.findByText("Никого не нашлось")).toBeTruthy();
  });

  it("opens a student's card with grades and schedule, and goes back", async () => {
    studentsApi.search.mockResolvedValue([
      {
        id: "s1",
        full_name: "Ахметов Алихан",
        login: "st.se241.01",
        group_id: "g1",
        group_code: "SE-24-1",
      },
    ]);
    studentsApi.get.mockResolvedValue({
      id: "s1",
      full_name: "Ахметов Алихан",
      login: "st.se241.01",
      group_id: "g1",
      group_code: "SE-24-1",
      curator_id: "c1",
      curator_name: "Касымова Сауле Нурлановна",
    });
    gradesApi.list.mockResolvedValue([
      {
        id: "grade1",
        student_id: "s1",
        group_id: "g1",
        term_id: "t1",
        subject_id: "sub1",
        kind: "class",
        lesson_id: "l1",
        held_on: "2026-09-01",
        points: 92,
        updated_at: "2026-09-01T10:00:00Z",
      },
    ]);
    structureApi.listSubjects.mockResolvedValue([
      { id: "sub1", code: "ALG", name: "Алгоритмы и структуры данных", department_id: "d1" },
    ]);
    structureApi.listLessons.mockResolvedValue([
      {
        id: "l1",
        term: { id: "t1", code: "2026-fall" },
        lesson_type: "practice",
        group: { id: "g1", code: "SE-24-1" },
        subject: { id: "sub1", code: "ALG", name: "Алгоритмы и структуры данных" },
        teacher: { id: "teacher1", full_name: "Абенов Ерлан Маратович" },
        room: null,
        weekday: 2,
        starts_at: "10:00",
        ends_at: "11:20",
        week_parity: "all",
      },
    ]);

    const user = userEvent.setup();
    renderWithProviders(<Students />);
    await user.type(screen.getByLabelText("Имя или логин"), "алихан");
    await user.click(await screen.findByText("Ахметов Алихан"));

    expect(await screen.findByText("Касымова Сауле Нурлановна", { exact: false })).toBeTruthy();
    expect(screen.getAllByText("Алгоритмы и структуры данных")).toHaveLength(2); // grades + schedule
    expect(screen.getByText("Занятие")).toBeTruthy();
    expect(screen.getByText("92")).toBeTruthy();
    expect(screen.getByText("Абенов Ерлан Маратович")).toBeTruthy();
    expect(screen.getByText("Вт")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "К поиску" }));
    expect(screen.getByLabelText("Имя или логин")).toBeTruthy();
  });
});

describe("Students: deep links", () => {
  beforeEach(() => {
    structureApi.listMembers = vi
      .fn()
      .mockResolvedValue([{ id: "s1", full_name: "Ахметов Алихан", login: "st.se241.01" }]);
  });

  it("opens the linked group's list", async () => {
    renderWithProviders(<Students initialGroup="g1" />);
    expect(await screen.findByText("Состав группы SE-24-1")).toBeTruthy();
    expect(await screen.findByText("Ахметов Алихан")).toBeTruthy();
    expect(structureApi.listMembers).toHaveBeenCalledWith("g1");
  });

  it("falls back to the plain screen on an unknown group", async () => {
    const onGroupChange = vi.fn();
    renderWithProviders(<Students initialGroup="nope" onGroupChange={onGroupChange} />);
    await screen.findByText("SE-24-1");
    expect(screen.queryByText(/Состав группы/)).toBeNull();
    expect(structureApi.listMembers).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(onGroupChange).toHaveBeenLastCalledWith(undefined));
  });

  it("writes the opened group back, and clears it on a second press", async () => {
    const onGroupChange = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<Students onGroupChange={onGroupChange} />);
    await user.click(await screen.findByRole("button", { name: "SE-24-1" }));
    await vi.waitFor(() => expect(onGroupChange).toHaveBeenLastCalledWith("g1"));
    await user.click(screen.getByRole("button", { name: "SE-24-1" }));
    await vi.waitFor(() => expect(onGroupChange).toHaveBeenLastCalledWith(undefined));
  });
});
