import { screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import type * as HomeLoad from "../useHomeLoad";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { resetHomeEntrance } from "../entrance";
import { SignalsBlock } from "./SignalsBlock";

const { structureApi, ratingsApi, profilesApi, useToday } = vi.hoisted(() => ({
  structureApi: { listGroups: vi.fn(), listTerms: vi.fn() },
  ratingsApi: { signals: vi.fn() },
  profilesApi: { get: vi.fn() },
  useToday: vi.fn(),
}));
vi.mock("../../../lib/authStore", () => ({
  authApi: {},
  structureApi,
  gradesApi: {},
  studentsApi: {},
  profilesApi,
  ratingsApi,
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
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    children,
    ...rest
  }: {
    to: string;
    params?: { studentId: string };
    children: ReactNode;
  }) => (
    <a href={to.replace("$studentId", params?.studentId ?? "")} {...rest}>
      {children}
    </a>
  ),
}));

const TODAY = { iso: "2026-12-08", nowMinutes: 9 * 60 };
const TERM = {
  id: "t1",
  code: "2026-fall",
  name: "Осенний семестр 2026",
  starts_on: "2026-09-01",
  ends_on: "2026-12-31",
  weeks: 18,
  week: { number: 15, parity: "odd" },
};
const GROUP_A = {
  id: "g1",
  code: "SE-24-1",
  department_id: "d",
  curator: { id: "me", full_name: "Я" },
  admission_year: null,
  course: null,
};
const GROUP_B = {
  id: "g2",
  code: "SE-24-2",
  department_id: "d",
  curator: { id: "me", full_name: "Я" },
  admission_year: null,
  course: null,
};

const signal = (student_id: string, full_name: string, before: number, recent: number) => ({
  student_id,
  full_name,
  before,
  recent,
  drop: Math.round((before - recent) * 10) / 10,
});

function noPublicContact() {
  return { contacts: { github: null, linkedin: null, telegram: null, whatsapp: null } };
}

beforeEach(() => {
  vi.clearAllMocks();
  resetHomeEntrance();
  useToday.mockReturnValue(TODAY);
  structureApi.listGroups.mockResolvedValue([GROUP_A, GROUP_B]);
  structureApi.listTerms.mockResolvedValue([TERM]);
  ratingsApi.signals.mockResolvedValue({ entries: [] });
  profilesApi.get.mockResolvedValue(noPublicContact());
});

function renderBlock() {
  return renderWithProviders(<SignalsBlock index={0} className="" />);
}

describe("SignalsBlock", () => {
  it("renders nothing when no group has a signal", async () => {
    renderBlock();
    await vi.waitFor(() => expect(ratingsApi.signals).toHaveBeenCalledTimes(2));
    expect(screen.queryByText("Падает средний балл")).toBeNull();
  });

  it("lists signals of every curated group, biggest drop first", async () => {
    ratingsApi.signals.mockImplementation((groupId: string) =>
      Promise.resolve({
        group_code: groupId === "g1" ? "SE-24-1" : "SE-24-2",
        entries:
          groupId === "g1"
            ? [signal("a", "Ахметов Алихан", 70, 62)]
            : [signal("b", "Исаев Максим", 80, 55)],
      }),
    );
    renderBlock();
    const heading = await screen.findByRole("heading", { name: "Падает средний балл" });
    const rows = within(heading.closest("section") as HTMLElement).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0] as HTMLElement).getByText("Исаев Максим")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText("SE-24-2")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText("\u221225,0")).toBeTruthy();
    expect(within(rows[1] as HTMLElement).getByText("Ахметов Алихан")).toBeTruthy();
  });

  it("offers to write only when the student shows a public contact", async () => {
    ratingsApi.signals.mockImplementation((groupId: string) =>
      Promise.resolve({
        group_code: groupId === "g1" ? "SE-24-1" : "SE-24-2",
        entries:
          groupId === "g1"
            ? [signal("a", "Ахметов Алихан", 70, 55)]
            : [signal("b", "Исаев Максим", 80, 60)],
      }),
    );
    profilesApi.get.mockImplementation((studentId: string) =>
      Promise.resolve(
        studentId === "a"
          ? {
              contacts: {
                github: null,
                linkedin: null,
                telegram: { value: "alikhan", public: true },
                whatsapp: null,
              },
            }
          : noPublicContact(),
      ),
    );
    renderBlock();
    const heading = await screen.findByRole("heading", { name: "Падает средний балл" });
    const section = heading.closest("section") as HTMLElement;
    const withContact = (await within(section).findByText("Ахметов Алихан")).closest(
      "li",
    ) as HTMLElement;
    const withoutContact = within(section).getByText("Исаев Максим").closest("li") as HTMLElement;
    const writeLink = within(withContact).getByRole("link", { name: "Написать в Telegram" });
    expect(writeLink.getAttribute("href")).toBe("https://t.me/alikhan");
    expect(within(withoutContact).queryByRole("link", { name: /Написать/ })).toBeNull();
    expect(within(withoutContact).getByRole("link", { name: "Открыть профиль" })).toBeTruthy();
  });
});
