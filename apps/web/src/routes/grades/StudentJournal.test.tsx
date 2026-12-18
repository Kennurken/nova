import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { StudentJournal } from "./StudentJournal";

const { api, authSnapshot } = vi.hoisted(() => ({
  api: {
    structure: { listTerms: vi.fn(), listLessons: vi.fn(), listSubjects: vi.fn() },
    // `live` (DF15) never resolves here, same as the real stream until it's aborted.
    grades: {
      list: vi.fn(),
      history: vi.fn(),
      live: vi.fn<(cb: (g: unknown) => void, opts?: { signal?: AbortSignal }) => Promise<void>>(
        () => new Promise(() => {}),
      ),
    },
    forecast: { mine: vi.fn() },
  },
  // `useSyncExternalStore` (via `ChainDrillBlock`'s `useAuth`) requires a referentially
  // stable snapshot; a fresh object literal on every call re-renders forever. A student
  // never has the role `ChainDrillBlock` checks for, so it stays hidden here either way.
  authSnapshot: { status: "signed-in" as const, me: null },
}));
vi.mock("../../lib/authStore", () => ({
  authApi: {},
  structureApi: api.structure,
  gradesApi: api.grades,
  studentsApi: {},
  profilesApi: {},
  ratingsApi: {},
  forecastApi: api.forecast,
  isDemo: false,
  getSnapshot: () => authSnapshot,
  subscribe: () => () => undefined,
}));

/** Same scale `GET /students/me/forecast` ships (`app/grades/final.py`): best first, F at 0. */
const SCALE = {
  admission_weight: 0.6,
  exam_weight: 0.4,
  pass_mark: 50,
  letters: [
    { letter: "A", from_score: 95 },
    { letter: "A-", from_score: 90 },
    { letter: "B+", from_score: 85 },
    { letter: "B", from_score: 80 },
    { letter: "B-", from_score: 75 },
    { letter: "C+", from_score: 70 },
    { letter: "C", from_score: 65 },
    { letter: "C-", from_score: 60 },
    { letter: "D+", from_score: 55 },
    { letter: "D", from_score: 50 },
    { letter: "F", from_score: 0 },
  ],
};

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
  api.forecast.mine.mockResolvedValue({ term_id: "fall", scale: SCALE, subjects: [] });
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

  it("lays a grade pushed live over the list, highlighted, without refetching (DF15)", async () => {
    let onGrade: ((g: ReturnType<typeof grade>) => void) | undefined;
    api.grades.live.mockImplementation((cb) => {
      onGrade = cb as (g: ReturnType<typeof grade>) => void;
      return new Promise(() => {});
    });
    renderWithProviders(<StudentJournal initial={{ subject: "alg" }} />);
    await screen.findByText("Алгоритмы");

    act(() => onGrade?.(grade("d", 90, "2026-09-16")));

    const button = await screen.findByRole("button", { name: /практика: 90\. Открыть историю/ });
    expect(button).toBeTruthy();
    expect(screen.getByText("Оценок: 4")).toBeTruthy();
    expect(screen.getByText(/Новая оценка по предмету/)).toBeTruthy();
    expect(api.grades.list).toHaveBeenCalledTimes(1);
  });

  it("keeps a subject row open once its live highlight fades (DF15)", async () => {
    let onGrade: ((g: ReturnType<typeof grade>) => void) | undefined;
    api.grades.live.mockImplementation((cb) => {
      onGrade = cb as (g: ReturnType<typeof grade>) => void;
      return new Promise(() => {});
    });
    renderWithProviders(<StudentJournal />);
    await screen.findByText("Алгоритмы");
    expect(screen.queryByRole("button", { name: /практика: 90/ })).toBeNull();

    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    act(() => onGrade?.(grade("d", 90, "2026-09-16")));
    expect(screen.getByRole("button", { name: /практика: 90/ })).toBeTruthy();

    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByRole("button", { name: /практика: 90/ })).toBeTruthy();
  });

  it("offers another try when the journal does not load", async () => {
    api.grades.list.mockRejectedValueOnce(new Error("down"));
    renderWithProviders(<StudentJournal />);
    await userEvent.click(await screen.findByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Мои предметы")).toBeTruthy();
  });

  describe("the exam forecast (DF9)", () => {
    const forecastOf = (over: Record<string, unknown>) => ({
      term_id: "fall",
      scale: SCALE,
      subjects: [
        {
          subject_id: "alg",
          subject_name: "Алгоритмы",
          midterm1: 70,
          midterm2: 80,
          admission: 75,
          admitted: true,
          exam: null,
          final: null,
          letter: null,
          needed: [
            { letter: "D", exam: 50 },
            { letter: "C", exam: 50 },
            { letter: "B", exam: 88 },
            { letter: "A", exam: null },
          ],
          ...over,
        },
      ],
    });

    it("moves the final score and the letter with the slider", async () => {
      api.forecast.mine.mockResolvedValue(forecastOf({}));
      renderWithProviders(<StudentJournal initial={{ subject: "alg" }} />);
      const slider = await screen.findByLabelText("Балл за экзамен");
      // 75 admission, 50 exam: 0.6*75 + 0.4*50 = 65 -> C.
      expect(await screen.findByText("При 65,0 баллах — C")).toBeTruthy();
      fireEvent.change(slider, { target: { value: "100" } });
      // 0.6*75 + 0.4*100 = 85 -> B+.
      expect(await screen.findByText("При 85,0 баллах — B+")).toBeTruthy();
      expect(screen.getByText("B от 88 баллов")).toBeTruthy();
      expect(screen.getByText("A: недостижимо в этом семестре")).toBeTruthy();
    });

    it("stays hidden without both midterms", async () => {
      api.forecast.mine.mockResolvedValue(
        forecastOf({ midterm2: null, admission: null, admitted: false, needed: [] }),
      );
      renderWithProviders(<StudentJournal initial={{ subject: "alg" }} />);
      await screen.findByText("Алгоритмы");
      expect(screen.queryByLabelText("Балл за экзамен")).toBeNull();
    });

    it("shows the final score and letter once the exam is graded, not the slider", async () => {
      api.forecast.mine.mockResolvedValue(forecastOf({ exam: 90, final: 81, letter: "B-" }));
      renderWithProviders(<StudentJournal initial={{ subject: "alg" }} />);
      await screen.findByText("Алгоритмы");
      expect(screen.queryByLabelText("Балл за экзамен")).toBeNull();
      expect(await screen.findByText("Допуск: 75,0 баллов")).toBeTruthy();
      expect(screen.getByText("При 81,0 баллах — B-")).toBeTruthy();
    });
  });
});
