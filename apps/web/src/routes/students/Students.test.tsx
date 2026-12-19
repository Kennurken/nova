import { screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLocale } from "../../lib/i18n";
import { renderWithProviders } from "../../test/render";
import { Students } from "./Students";

const { studentsApi, structureApi, gradesApi, profilesApi, ratingsApi } = vi.hoisted(() => ({
  studentsApi: { search: vi.fn(), get: vi.fn() },
  structureApi: {
    listGroups: vi.fn(),
    listSubjects: vi.fn(),
    listLessons: vi.fn(),
    listMembers: vi.fn(),
    listTerms: vi.fn(),
  },
  gradesApi: { list: vi.fn() },
  profilesApi: { get: vi.fn() },
  ratingsApi: { group: vi.fn() },
}));
vi.mock("../../lib/authStore", () => ({
  studentsApi,
  structureApi,
  gradesApi,
  profilesApi,
  ratingsApi,
}));

const LONG_NAME = "Жұмабекқызы Әйгерім-Айнұр Нұрсұлтанқызы Қожахметова-Сәрсенбаева";

const ALIKHAN = {
  id: "s1",
  full_name: "Ахметов Алихан",
  login: "st.se241.01",
  group_id: "g1",
  group_code: "SE-24-1",
};

const PHOTO = "data:image/jpeg;base64,AAAA";

/** The profile as the API answers it to staff: hidden contacts come as null. */
function mockProfile(whatsapp: string | null) {
  profilesApi.get.mockResolvedValue({
    photo: PHOTO,
    contacts: {
      github: null,
      linkedin: null,
      telegram: null,
      whatsapp: whatsapp ? { value: whatsapp, public: true } : null,
    },
    cosmetics: { theme: null, frame: "frame.gold", portfolio: null },
  });
}

function mockCard() {
  mockProfile("77001234567");
  studentsApi.get.mockResolvedValue({
    ...ALIKHAN,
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
    {
      id: "grade2",
      student_id: "s1",
      group_id: "g1",
      term_id: "t1",
      subject_id: "sub1",
      kind: "class",
      lesson_id: "l2",
      held_on: "2026-09-08",
      points: 41,
      updated_at: "2026-09-08T10:00:00Z",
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
}

beforeEach(() => {
  vi.clearAllMocks();
  structureApi.listGroups.mockResolvedValue([
    {
      id: "g1",
      code: "SE-24-1",
      department_id: "d1",
      curator: null,
      admission_year: null,
      course: null,
    },
    {
      id: "g2",
      code: "SE-24-2",
      department_id: "d1",
      curator: null,
      admission_year: null,
      course: null,
    },
  ]);
  structureApi.listMembers.mockImplementation((groupId: string) =>
    Promise.resolve(
      groupId === "g1"
        ? [
            { id: "s1", full_name: "Ахметов Алихан", login: "st.se241.01" },
            { id: "s2", full_name: LONG_NAME, login: "st.se241.02" },
          ]
        : [],
    ),
  );
  studentsApi.search.mockResolvedValue([]);
  structureApi.listTerms.mockResolvedValue([{ id: "t1", week: 3 }]);
  ratingsApi.group.mockResolvedValue({
    entries: [{ student_id: "s1", photo: PHOTO, frame: "frame.gold" }],
  });
});

/** A button standing in for the language switch in the shell. */
function ToKazakh() {
  const { setLocale } = useLocale();
  return (
    <button type="button" onClick={() => setLocale("kk")}>
      kk
    </button>
  );
}

describe("Students: groups", () => {
  it("opens the first group's list straight away, no search needed", async () => {
    renderWithProviders(<Students />);
    expect(await screen.findByText("Ахметов Алихан")).toBeTruthy();
    expect(screen.getByText(LONG_NAME)).toBeTruthy();
    expect(screen.getByRole("button", { name: "SE-24-1" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(structureApi.listMembers).toHaveBeenCalledWith("g1");
  });

  it("loads the names again in the new language, keeping the list meanwhile", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <ToKazakh />
        <Students />
      </>,
    );
    await screen.findByText("Ахметов Алихан");
    structureApi.listMembers.mockImplementation(() => new Promise(() => {}));
    await user.click(screen.getByRole("button", { name: "kk" }));
    expect(structureApi.listMembers).toHaveBeenCalledTimes(2);
    expect(structureApi.listGroups).toHaveBeenCalledTimes(2);
    // Still the old names, not a skeleton, until the Kazakh ones land.
    expect(screen.getByText("Ахметов Алихан")).toBeTruthy();
  });

  it("switches groups with the chips and shows an empty group's own state", async () => {
    const onGroupChange = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<Students onGroupChange={onGroupChange} />);
    await screen.findByText("Ахметов Алихан");
    await vi.waitFor(() => expect(onGroupChange).toHaveBeenLastCalledWith("g1"));

    await user.click(screen.getByRole("button", { name: "SE-24-2" }));
    expect(await screen.findByText("В этой группе пока никого нет")).toBeTruthy();
    expect(screen.getByRole("button", { name: "SE-24-2" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    await vi.waitFor(() => expect(onGroupChange).toHaveBeenLastCalledWith("g2"));
  });

  it("opens the linked group, and falls back to the first group on an unknown id", async () => {
    const { unmount } = renderWithProviders(<Students initialGroup="g2" />);
    expect(await screen.findByText("В этой группе пока никого нет")).toBeTruthy();
    unmount();

    const onGroupChange = vi.fn();
    renderWithProviders(<Students initialGroup="nope" onGroupChange={onGroupChange} />);
    expect(await screen.findByText("Ахметов Алихан")).toBeTruthy();
    await vi.waitFor(() => expect(onGroupChange).toHaveBeenLastCalledWith("g1"));
  });

  it("has its own state when the person has no groups", async () => {
    structureApi.listGroups.mockResolvedValue([]);
    renderWithProviders(<Students />);
    expect(await screen.findByText("Групп пока нет")).toBeTruthy();
    expect(structureApi.listMembers).not.toHaveBeenCalled();
  });

  it("offers a retry when the list fails to load", async () => {
    structureApi.listMembers.mockRejectedValueOnce(new Error("offline"));
    const user = userEvent.setup();
    renderWithProviders(<Students />);
    await user.click(await screen.findByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Ахметов Алихан")).toBeTruthy();
  });
});

describe("Students: search", () => {
  it("filters inside the open group from the first letter, without the server", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Students />);
    await screen.findByText("Ахметов Алихан");
    await user.type(screen.getByLabelText("Имя или логин"), "ә");
    expect(screen.queryByText("Ахметов Алихан")).toBeNull();
    expect(screen.getByText(LONG_NAME)).toBeTruthy();

    await user.clear(screen.getByLabelText("Имя или логин"));
    await user.type(screen.getByLabelText("Имя или логин"), "zzz");
    expect(screen.getByText("В группе SE-24-1 никого не нашлось")).toBeTruthy();
    expect(studentsApi.search).not.toHaveBeenCalled();
  });

  it("searches all groups on the server from two characters", async () => {
    studentsApi.search.mockResolvedValue([ALIKHAN]);
    const onGroupChange = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<Students onGroupChange={onGroupChange} />);
    await user.click(await screen.findByRole("button", { name: "Все мои группы" }));
    await vi.waitFor(() => expect(onGroupChange).toHaveBeenLastCalledWith("all"));
    expect(screen.getByText("Введите имя или логин")).toBeTruthy();

    await user.type(screen.getByLabelText("Имя или логин"), "а");
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(studentsApi.search).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("Имя или логин"), "лихан");
    expect(await screen.findByText("Ахметов Алихан")).toBeTruthy();
    expect(screen.getByText("st.se241.01 · SE-24-1")).toBeTruthy();
    expect(studentsApi.search).toHaveBeenLastCalledWith({ q: "алихан" });

    studentsApi.search.mockResolvedValue([]);
    await user.clear(screen.getByLabelText("Имя или логин"));
    await user.type(screen.getByLabelText("Имя или логин"), "zzz");
    expect(await screen.findByText("Никого не нашлось")).toBeTruthy();
  });
});

describe("Students: card", () => {
  it("opens a card with grades and a schedule tab, and goes back", async () => {
    mockCard();
    const onStudentChange = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<Students onStudentChange={onStudentChange} />);
    await user.click(await screen.findByRole("button", { name: /Ахметов Алихан/ }));
    expect(onStudentChange).toHaveBeenLastCalledWith("s1", "open");

    const card = await screen.findByRole("region", { name: "Ахметов Алихан" });
    expect(await within(card).findByText("Касымова Сауле Нурлановна")).toBeTruthy();
    expect(within(card).getByText("SE-24-1")).toBeTruthy();
    const grades = within(card).getByRole("tabpanel");
    expect(within(grades).getByText("92")).toBeTruthy();
    // Newest first, and a low score says so in words, not only in colour.
    const rows = within(grades).getAllByRole("row");
    expect(rows[1]?.textContent).toContain("41");
    expect(within(grades).getByText(", низкий балл")).toBeTruthy();

    await user.click(within(card).getByRole("tab", { name: "Расписание" }));
    const schedule = within(card).getByRole("tabpanel");
    expect(within(schedule).getByText("Абенов Ерлан Маратович")).toBeTruthy();
    expect(within(schedule).getByText("Вт")).toBeTruthy();

    await user.click(within(card).getByRole("button", { name: "К списку" }));
    expect(onStudentChange).toHaveBeenLastCalledWith(undefined, "back");
    expect(screen.queryByRole("region", { name: "Ахметов Алихан" })).toBeNull();
  });

  it("moves between tabs with the arrow keys", async () => {
    mockCard();
    const user = userEvent.setup();
    renderWithProviders(<Students student="s1" />);
    const tab = await screen.findByRole("tab", { name: "Оценки" });
    tab.focus();
    await user.keyboard("{ArrowRight}");
    const schedule = screen.getByRole("tab", { name: "Расписание" });
    expect(schedule.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(schedule);
  });

  it("follows the student from the URL and marks the open row", async () => {
    mockCard();
    const { rerender } = renderWithProviders(<Students student="s1" />);
    await screen.findByRole("region", { name: "Ахметов Алихан" });
    const row = await screen.findByRole("button", { name: /Ахметов Алихан/ });
    expect(row.getAttribute("aria-current")).toBe("true");

    rerender(<Students student={undefined} />);
    expect(screen.queryByRole("region", { name: "Ахметов Алихан" })).toBeNull();
    expect(screen.getByText("Выберите студента")).toBeTruthy();
  });

  it("shows a retry when the card fails to load", async () => {
    mockCard();
    studentsApi.get.mockRejectedValueOnce(new Error("offline"));
    const user = userEvent.setup();
    renderWithProviders(<Students student="s1" />);
    await user.click(await screen.findByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Касымова Сауле Нурлановна")).toBeTruthy();
  });
});

describe("Students: roster only (no students:search)", () => {
  it("lists the group without card buttons and without the all-groups chip", async () => {
    renderWithProviders(<Students canSearch={false} student="s1" />);
    expect(await screen.findByText("Ахметов Алихан")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Ахметов Алихан/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Все мои группы" })).toBeNull();
    expect(screen.getByText("Состав групп, в которых вы ведёте занятия.")).toBeTruthy();
    // A card link is ignored: the API would answer 404.
    expect(screen.queryByRole("region", { name: /Ахметов/ })).toBeNull();
    expect(studentsApi.get).not.toHaveBeenCalled();
  });

  it("shows a student their own group as classmates, without a group picker", async () => {
    structureApi.listMembers.mockResolvedValue([
      { id: "me", full_name: "Ахметова Асель", login: null },
      { id: "s9", full_name: "Сапарова Дана", login: null },
    ]);
    renderWithProviders(<Students canSearch={false} classmatesOf="me" />);
    expect(await screen.findByRole("heading", { level: 1, name: "Однокурсники" })).toBeTruthy();
    const me = (await screen.findByText("это вы")).closest("li");
    expect(me?.textContent).toContain("Ахметова Асель");
    expect(screen.getByText(/^Группа SE-24-1\./)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Группа" })).toBeNull();
    expect(screen.getByLabelText("Имя однокурсника")).toBeTruthy();
  });

  it("links names to profiles in a roster and in the open card", async () => {
    const profileLink = (id: string, name: ReactNode) => <a href={`/students/${id}`}>{name}</a>;
    const { unmount } = renderWithProviders(
      <Students canSearch={false} profileLink={profileLink} />,
    );
    const links = await screen.findAllByRole("link");
    expect(links[0]?.getAttribute("href")).toEqual("/students/s1");
    unmount();
    mockCard();
    renderWithProviders(<Students student="s1" profileLink={profileLink} />);
    expect(
      (await screen.findByRole("link", { name: "Открыть профиль" })).getAttribute("href"),
    ).toEqual("/students/s1");
  });

  it("keeps rows without a visible login as plain text", async () => {
    structureApi.listMembers.mockResolvedValue([
      { id: "s9", full_name: "Сапарова Дана", login: null },
    ]);
    renderWithProviders(<Students />);
    expect(await screen.findByText("Сапарова Дана")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Сапарова/ })).toBeNull();
  });
});

describe("Students: faces and WhatsApp (DSN-115)", () => {
  it("shows the photo and the frame beside the name, initials for the rest", async () => {
    const { container } = renderWithProviders(<Students />);
    const row = await screen.findByRole("button", { name: /Ахметов Алихан/ });
    await waitFor(() => expect(row.querySelector("img")?.getAttribute("src")).toBe(PHOTO));
    expect(row.querySelector("img")?.className).toContain("--color-gold");
    // One request for the whole group, not one per student.
    expect(ratingsApi.group).toHaveBeenCalledTimes(1);
    expect(ratingsApi.group).toHaveBeenCalledWith("g1", "t1");
    expect(container.querySelector("#student-row-s2")?.textContent).toContain("ЖӘ");
  });

  it("keeps the list when the faces do not load", async () => {
    ratingsApi.group.mockRejectedValue(new Error("down"));
    renderWithProviders(<Students />);
    const row = await screen.findByRole("button", { name: /Ахметов Алихан/ });
    await waitFor(() => expect(ratingsApi.group).toHaveBeenCalled());
    expect(row.textContent).toContain("АА");
    expect(screen.queryByRole("button", { name: "Повторить" })).toBeNull();
  });

  it("links to the WhatsApp number the student shows", async () => {
    mockCard();
    renderWithProviders(<Students student="s1" />);
    const link = await screen.findByRole("link", { name: /\+7 700 123 45 67/ });
    expect(link.getAttribute("href")).toBe("https://wa.me/77001234567");
  });

  it("says so in words when the number is absent or hidden", async () => {
    mockCard();
    mockProfile(null);
    renderWithProviders(<Students student="s1" />);
    expect(await screen.findByText("Номер не указан или скрыт")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /700/ })).toBeNull();
  });

  it("opens the card without the profile when that fails", async () => {
    mockCard();
    profilesApi.get.mockRejectedValue(new Error("down"));
    renderWithProviders(<Students student="s1" />);
    expect(await screen.findByText("Касымова Сауле Нурлановна")).toBeTruthy();
    expect(screen.queryByText("WhatsApp")).toBeNull();
  });
});

describe("Students: announcements", () => {
  it("tells screen readers how many students the filter left", async () => {
    const user = userEvent.setup();
    renderWithProviders(<Students />);
    await screen.findByText("Ахметов Алихан");
    expect(screen.getByRole("status").textContent).toBe("");
    await user.type(screen.getByLabelText("Имя или логин"), "алих");
    expect(screen.getByRole("status").textContent).toBe("Найдено студентов: 1");
  });
});
