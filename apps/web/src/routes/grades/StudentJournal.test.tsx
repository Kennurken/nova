import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { StudentJournal } from "./StudentJournal";

const { api } = vi.hoisted(() => ({
  api: {
    structure: { listTerms: vi.fn(), listLessons: vi.fn(), listSubjects: vi.fn() },
    grades: { list: vi.fn(), history: vi.fn() },
  },
}));
vi.mock("../../lib/authStore", () => ({
  authApi: {},
  structureApi: api.structure,
  gradesApi: api.grades,
  studentsApi: {},
  ratingsApi: {},
  getSnapshot: () => ({ status: "signed-in" }),
  subscribe: () => () => undefined,
}));

const term = (id: string, name: string, current: boolean) => ({
  id,
  code: id,
  name,
  starts_on: "2026-09-01",
  ends_on: "2026-12-31",
  weeks: 18,
  week: current ? { number: 15, parity: "odd" } : null,
});
const lesson = (id: string, subject: string, name: string) => ({
  id,
  lesson_type: "practice",
  subject: { id: subject, code: subject, name },
  teacher: { id: "p", full_name: "Абенов Ерлан Маратович" },
});
const grade = (id: string, points: number, held_on: string | null, over = {}) => ({
  id,
  student_id: "me",
  group_id: "g",
  term_id: "fall",
  subject_id: "alg",
  kind: "class",
  lesson_id: "l1",
  held_on,
  points,
  updated_at: "",
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  api.structure.listTerms.mockResolvedValue([
    term("spring", "Весенний семестр", false),
    term("fall", "Осенний семестр", true),
  ]);
  api.structure.listLessons.mockResolvedValue([
    lesson("l1", "alg", "Алгоритмы"),
    lesson("l2", "web", "Веб"),
  ]);
  api.structure.listSubjects.mockResolvedValue([{ id: "alg", code: "ALG", name: "Алгоритмы" }]);
  api.grades.list.mockResolvedValue([
    grade("a", 80, "2026-09-02"),
    grade("b", 40, "2026-09-09"),
    grade("c", 66, null, { kind: "midterm1", lesson_id: null }),
  ]);
  api.grades.history.mockResolvedValue({ events: [], intact: true });
});

describe("StudentJournal", () => {
  it("asks for the running term without naming a student and shows the average", async () => {
    renderWithProviders(<StudentJournal />);
    const summary = await screen.findByRole("region", { name: "Итоги семестра" });
    expect(within(summary).getByText("62,0")).toBeTruthy();
    expect(within(summary).getByText("Оценок: 3")).toBeTruthy();
    expect(api.grades.list).toHaveBeenCalledWith({ term_id: "fall" });
  });

  it("lists every subject of the timetable, the ones without grades too", async () => {
    renderWithProviders(<StudentJournal />);
    expect(await screen.findByText("Веб")).toBeTruthy();
    expect(screen.getByText("По этому предмету оценок пока нет.")).toBeTruthy();
  });

  it("opens the history of a grade and gives the focus back", async () => {
    renderWithProviders(<StudentJournal initial={{ subject: "alg" }} />);
    const button = await screen.findByRole("button", { name: /практика: 40. Открыть историю/ });
    await userEvent.click(button);
    expect(api.grades.history).toHaveBeenCalledWith("b");
    await userEvent.click(await screen.findByRole("button", { name: "Скрыть историю" }));
    expect(document.activeElement).toBe(button);
  });

  it("walks the weeks of the chart with the arrow keys", async () => {
    renderWithProviders(<StudentJournal />);
    const chart = await screen.findByRole("group", { name: /График среднего балла/ });
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("40,0 неделя 2, оценок: 1");
    fireEvent.keyDown(chart, { key: "ArrowLeft" });
    expect(status.textContent).toBe("80,0 неделя 1, оценок: 1");
    fireEvent.keyDown(chart, { key: "ArrowLeft" });
    expect(status.textContent).toBe("80,0 неделя 1, оценок: 1");
  });

  it("changes the term and reports it for the address", async () => {
    const onTermChange = vi.fn();
    renderWithProviders(<StudentJournal onTermChange={onTermChange} />);
    const picker = await screen.findByLabelText("Учебный период");
    await userEvent.selectOptions(picker, "spring");
    expect(onTermChange).toHaveBeenCalledWith("spring");
    await vi.waitFor(() => expect(api.grades.list).toHaveBeenCalledWith({ term_id: "spring" }));
    await userEvent.selectOptions(screen.getByLabelText("Учебный период"), "fall");
    expect(onTermChange).toHaveBeenLastCalledWith(undefined);
  });

  it("offers another try when the journal does not load", async () => {
    api.grades.list.mockRejectedValueOnce(new Error("down"));
    renderWithProviders(<StudentJournal />);
    await userEvent.click(await screen.findByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Мои предметы")).toBeTruthy();
  });
});
