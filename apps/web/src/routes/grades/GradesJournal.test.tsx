import { screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { LessonOut, TermOut } from "@nova/api-client";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { useLocale } from "../../lib/i18n";
import { renderWithProviders } from "../../test/render";
import { clearToasts, Toaster } from "../../ui/Toast";
import { GradesJournal } from "./GradesJournal";

const { structureApi, gradesApi, useAuth } = vi.hoisted(() => ({
  structureApi: { listTerms: vi.fn(), listLessons: vi.fn(), listMembers: vi.fn() },
  gradesApi: { list: vi.fn(), setClassGrade: vi.fn() },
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
    // Class cells are named by date; РК1, РК2 and the exam sit in their own group on the
    // right, and the student's name is a row header, not a cell.
    const buttons = await screen.findAllByRole("button", { name: /^Баллы за \d/ });
    const cells = screen.getAllByRole("cell");
    const gradeCellCount = cells.length - 3; // minus РК1, РК2, exam
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.length).toBe(gradeCellCount / 2);
    // A teacher of one class of the subject may set its milestones.
    expect(screen.getAllByRole("button", { name: /^Баллы за (Рубежный|Экзамен)/ })).toHaveLength(3);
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
    expect(buttons.length).toBe(cells.length); // every grade cell is editable, milestones too
  });
});

describe("GradesJournal: saved grade", () => {
  it("confirms a save with a toast naming the student and the date", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-06T12:00:00") });
    onTestFinished(() => {
      vi.useRealTimers();
      clearToasts();
    });
    structureApi.listLessons.mockResolvedValue([lesson({ id: "mine" })]);
    gradesApi.setClassGrade.mockImplementation(async (studentId, lessonId, body) => ({
      id: "g1",
      student_id: studentId,
      kind: "class",
      lesson_id: lessonId,
      held_on: body.held_on,
      points: body.points,
    }));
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
    renderWithProviders(
      <>
        <GradesJournal />
        <Toaster />
      </>,
    );
    await pickGroupAndSubject(user);
    const [cell] = await screen.findAllByRole("button", { name: /^Баллы за 01\.12/ });
    if (!cell) throw new Error("no cell for 01.12");
    await user.click(cell);
    await user.type(screen.getByRole("spinbutton", { name: /^Баллы за 01\.12/ }), "91{Enter}");

    const region = screen.getByRole("status", { name: "Уведомления" });
    await vi.waitFor(() =>
      expect(region.textContent).toBe("Оценка 91 сохранена: Ахметов Алихан, 01.12"),
    );
  });
});

function ToKazakh() {
  const { setLocale } = useLocale();
  return (
    <button type="button" onClick={() => setLocale("kk")}>
      kk
    </button>
  );
}

describe("GradesJournal: language switch", () => {
  it("loads names again in place, keeping the group, subject and table", async () => {
    structureApi.listLessons.mockResolvedValue([lesson()]);
    useAuth.mockReturnValue({ status: "signed-in", me: null });
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <ToKazakh />
        <GradesJournal initial={{ group: "group1", subject: "subject1" }} />
      </>,
    );
    await screen.findAllByText("Ахметов А.");
    structureApi.listMembers.mockImplementation(() => new Promise(() => {}));
    await user.click(screen.getByRole("button", { name: "kk" }));
    expect(structureApi.listLessons).toHaveBeenCalledTimes(2);
    expect(structureApi.listMembers).toHaveBeenCalledTimes(2);
    // No skeleton: the table and its names stay until the Kazakh ones land.
    expect(screen.getAllByText("Ахметов А.").length).toBeGreaterThan(0);
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
    expect((screen.getByLabelText("Топ") as HTMLSelectElement).value).toBe("group1");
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

describe("GradesJournal: deep links", () => {
  const teacher = {
    status: "signed-in",
    me: {
      id: "teacherA",
      kind: "user",
      login: "t.abenov",
      role: "teacher",
      university_id: "u1",
      session_id: "s1",
    },
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-06T12:00:00") });
    onTestFinished(() => void vi.useRealTimers());
    structureApi.listLessons.mockResolvedValue([
      lesson({ teacher: { id: "teacherA", full_name: "Абенов Ерлан Маратович" } }),
    ]);
    useAuth.mockReturnValue(teacher);
  });

  it("opens straight on the group and subject from the link", async () => {
    renderWithProviders(
      <GradesJournal
        initial={{ group: "group1", subject: "subject1" }}
        onSelectionChange={vi.fn()}
      />,
    );
    await screen.findAllByRole("button", { name: /^Баллы за/ });
    expect((screen.getByLabelText("Группа") as HTMLSelectElement).value).toBe("group1");
    expect((screen.getByLabelText("Предмет") as HTMLSelectElement).value).toBe("subject1");
    expect(gradesApi.list).toHaveBeenCalledWith({
      group_id: "group1",
      subject_id: "subject1",
      term_id: "term1",
    });
  });

  it("falls back to the pickers on unknown ids, without asking for their members", async () => {
    const onSelectionChange = vi.fn();
    renderWithProviders(
      <GradesJournal
        initial={{ group: "nope", subject: "nada", term: "gone" }}
        onSelectionChange={onSelectionChange}
      />,
    );
    await screen.findByText("Выберите группу и предмет");
    expect((screen.getByLabelText("Группа") as HTMLSelectElement).value).toBe("");
    expect(structureApi.listMembers).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(onSelectionChange).toHaveBeenLastCalledWith({}));
  });

  it("focuses the column of the linked date and keeps the date in the link", async () => {
    const onSelectionChange = vi.fn();
    // Lessons are on Tuesdays; 2026-12-01 is one.
    renderWithProviders(
      <GradesJournal
        initial={{ group: "group1", subject: "subject1", date: "2026-12-01" }}
        onSelectionChange={onSelectionChange}
      />,
    );
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView; // jsdom has none
    await screen.findAllByRole("button", { name: /^Баллы за/ });
    // Wait for the header itself: <body> also contains "01.12", so a text check alone races.
    await vi.waitFor(() => expect(document.activeElement?.getAttribute("tabindex")).toBe("-1"));
    expect(document.activeElement?.textContent).toContain("01.12");
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    await vi.waitFor(() =>
      expect(onSelectionChange).toHaveBeenLastCalledWith({
        group: "group1",
        subject: "subject1",
        date: "2026-12-01",
      }),
    );
  });

  it("writes the picker choice back and drops the date", async () => {
    const onSelectionChange = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<GradesJournal onSelectionChange={onSelectionChange} />);
    await pickGroupAndSubject(user);
    await vi.waitFor(() =>
      expect(onSelectionChange).toHaveBeenLastCalledWith({ group: "group1", subject: "subject1" }),
    );
  });
});

describe("GradesJournal: last journal and names", () => {
  const teacher = {
    status: "signed-in",
    me: {
      id: "teacherA",
      kind: "user",
      login: "t.abenov",
      role: "teacher",
      university_id: "u1",
      session_id: "s1",
    },
  };

  beforeEach(() => {
    localStorage.clear();
    structureApi.listLessons.mockResolvedValue([lesson()]);
    useAuth.mockReturnValue(teacher);
  });

  it("reopens the journal this person had open last time", async () => {
    const user = userEvent.setup();
    const first = renderWithProviders(<GradesJournal />);
    await pickGroupAndSubject(user);
    await screen.findAllByRole("button", { name: /^Баллы за/ });
    first.unmount();

    renderWithProviders(<GradesJournal />);
    await screen.findAllByRole("button", { name: /^Баллы за/ });
    expect((screen.getByLabelText("Группа") as HTMLSelectElement).value).toBe("group1");
    expect((screen.getByLabelText("Предмет") as HTMLSelectElement).value).toBe("subject1");
  });

  it("shows 'Фамилия И.' on one line, the full name in the title", async () => {
    structureApi.listMembers.mockResolvedValue([
      { id: "student1", full_name: "Ахметова Асель Ержановна", login: "st.se241.01" },
    ]);
    renderWithProviders(<GradesJournal initial={{ group: "group1", subject: "subject1" }} />);
    const header = await screen.findByRole("rowheader");
    expect(header.getAttribute("title")).toBe("Ахметова Асель Ержановна");
    expect(header.textContent).toContain("Ахметова А.");
  });
});

describe("GradesJournal: empty group", () => {
  it("says the group has no students instead of an empty grid", async () => {
    structureApi.listLessons.mockResolvedValue([lesson()]);
    structureApi.listMembers.mockResolvedValue([]);
    useAuth.mockReturnValue({ status: "signed-in", me: null });
    renderWithProviders(<GradesJournal initial={{ group: "group1", subject: "subject1" }} />);
    expect(await screen.findByText("В группе пока нет студентов")).toBeTruthy();
  });
});
