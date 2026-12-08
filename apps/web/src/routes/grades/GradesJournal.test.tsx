import { screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { LessonOut, TermOut } from "@nova/api-client";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { GradesJournal } from "./GradesJournal";

const { structureApi, gradesApi, useAuth } = vi.hoisted(() => ({
  structureApi: { listTerms: vi.fn(), listLessons: vi.fn(), listMembers: vi.fn() },
  gradesApi: { list: vi.fn() },
  useAuth: vi.fn(),
}));
vi.mock("../../lib/authStore", () => ({ structureApi, gradesApi }));
vi.mock("../../lib/useAuth", () => ({ useAuth }));

const TERM: TermOut = {
  id: "term1",
  code: "2026-fall",
  name: "Осенний семестр 2026",
  starts_on: "2026-09-01",
  ends_on: "2026-12-31",
  weeks: 18,
  week: { number: 11, parity: "odd" },
};

function lesson(overrides: Partial<LessonOut> = {}): LessonOut {
  return {
    id: "lesson1",
    term: { id: "term1", code: "2026-fall" },
    lesson_type: "practice",
    group: { id: "group1", code: "SE-24-1" },
    subject: { id: "subject1", code: "ALG", name: "Алгоритмы и структуры данных" },
    teacher: { id: "teacherA", full_name: "Абенов Ерлан Маратович" },
    room: null,
    weekday: 2,
    starts_at: "10:00",
    ends_at: "11:20",
    week_parity: "all",
    ...overrides,
  };
}

const MEMBER = { id: "student1", full_name: "Ахметов Алихан", login: "st.se241.01" };

beforeEach(() => {
  vi.clearAllMocks();
  structureApi.listTerms.mockResolvedValue([TERM]);
  structureApi.listMembers.mockResolvedValue([MEMBER]);
  gradesApi.list.mockResolvedValue([]);
});

async function pickGroupAndSubject(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole("option", { name: "SE-24-1" });
  await user.selectOptions(screen.getByLabelText("Группа"), "SE-24-1");
  await screen.findByRole("option", { name: "Алгоритмы и структуры данных" });
  await user.selectOptions(screen.getByLabelText("Предмет"), "Алгоритмы и структуры данных");
}

describe("GradesJournal: per-lesson edit rights", () => {
  it("lets a teacher edit only the lessons that are theirs", async () => {
    // Columns run up to today: pin a Sunday so the Tuesday and Thursday lessons have
    // held the same number of times (on a Tuesday the counts differ by one).
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-06T12:00:00") });
    onTestFinished(() => void vi.useRealTimers());
    structureApi.listLessons.mockResolvedValue([
      lesson({ id: "mine", teacher: { id: "teacherA", full_name: "Абенов Ерлан Маратович" } }),
      lesson({
        id: "not-mine",
        weekday: 4,
        teacher: { id: "teacherB", full_name: "Соколова Ирина Викторовна" },
      }),
    ]);
    useAuth.mockReturnValue({
      status: "signed-in",
      me: {
        id: "teacherA",
        kind: "user",
        login: "t.abenov",
        role: "teacher",
        university_id: "u1",
        session_id: "s1",
      },
    });

    const user = userEvent.setup();
    renderWithProviders(<GradesJournal />);
    await pickGroupAndSubject(user);

    // Both lessons recur weekly across the whole term (same span, "all" parity), so
    // each contributes an equal number of columns; only "mine"'s should be editable.
    const buttons = await screen.findAllByRole("button", { name: /^Баллы за/ });
    const cells = screen.getAllByRole("cell");
    const gradeCellCount = cells.length - 1; // minus the student-name cell
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.length).toBe(gradeCellCount / 2);
  });

  it("lets a university admin edit every lesson", async () => {
    structureApi.listLessons.mockResolvedValue([
      lesson({ id: "a", teacher: { id: "teacherA", full_name: "A" } }),
      lesson({ id: "b", weekday: 4, teacher: { id: "teacherB", full_name: "B" } }),
    ]);
    useAuth.mockReturnValue({
      status: "signed-in",
      me: {
        id: "admin1",
        kind: "user",
        login: "demo.admin",
        role: "university_admin",
        university_id: "u1",
        session_id: "s1",
      },
    });

    const user = userEvent.setup();
    renderWithProviders(<GradesJournal />);
    await pickGroupAndSubject(user);

    const buttons = await screen.findAllByRole("button", { name: /^Баллы за/ });
    const cells = screen.getAllByRole("cell");
    expect(buttons.length).toBe(cells.length - 1); // every grade cell is editable
  });
});

describe("GradesJournal: error states", () => {
  it("shows a retry when the terms load fails, and recovers", async () => {
    structureApi.listTerms.mockRejectedValueOnce(new Error("network"));
    useAuth.mockReturnValue({ status: "signed-in", me: null });

    renderWithProviders(<GradesJournal />);
    const retry = await screen.findByRole("button", { name: "Повторить" });

    structureApi.listTerms.mockResolvedValue([TERM]);
    const user = userEvent.setup();
    await user.click(retry);
    expect(await screen.findByLabelText("Группа")).toBeTruthy();
  });

  it("shows a retry when the grade/member table fails to load", async () => {
    structureApi.listLessons.mockResolvedValue([lesson()]);
    gradesApi.list.mockRejectedValueOnce(new Error("network"));
    useAuth.mockReturnValue({
      status: "signed-in",
      me: {
        id: "teacherA",
        kind: "user",
        login: "t.abenov",
        role: "teacher",
        university_id: "u1",
        session_id: "s1",
      },
    });

    const user = userEvent.setup();
    renderWithProviders(<GradesJournal />);
    await pickGroupAndSubject(user);
    expect(await screen.findByRole("button", { name: "Повторить" })).toBeTruthy();
  });
});

describe("GradesJournal: two classes on one date", () => {
  it("names each cell by date and class type, so they don't share a label", async () => {
    structureApi.listLessons.mockResolvedValue([
      lesson({ id: "lecture", lesson_type: "lecture", starts_at: "08:30", ends_at: "09:50" }),
      lesson({ id: "lab", lesson_type: "lab", starts_at: "15:30", ends_at: "16:50" }),
    ]);
    useAuth.mockReturnValue({
      status: "signed-in",
      me: {
        id: "teacherA",
        kind: "user",
        login: "t.abenov",
        role: "teacher",
        university_id: "u1",
        session_id: "s1",
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<GradesJournal />);
    await pickGroupAndSubject(user);
    expect(
      (await screen.findAllByRole("button", { name: /^Баллы за 01\.09, лекция$/ })).length,
    ).toBe(1);
    expect(screen.getAllByRole("button", { name: /^Баллы за 01\.09, лабораторная$/ })).toHaveLength(
      1,
    );
  });
});
