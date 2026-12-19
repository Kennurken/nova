import { configure, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import AdminHome from "./AdminHome";
import { resetHomeEntrance } from "../entrance";

// The real mock API of the demo university is the data; only the sign-in is done here.
const session = vi.hoisted(() => ({ token: "" }));
vi.mock("../../../lib/authStore", async () => {
  const { demoFetch } = await import("../../../demo/mockApi");
  const api = await import("@nova/api-client");
  const client = api.createApiClient({
    baseUrl: "https://nova.demo",
    getAccessToken: () => session.token,
    fetch: demoFetch,
  });
  return {
    authApi: api.createAuthApi(client),
    gradesApi: api.createGradesApi(client),
    structureApi: api.createStructureApi(client),
    studentsApi: api.createStudentsApi(client),
    profilesApi: api.createProfilesApi(client),
    ratingsApi: api.createRatingsApi(client),
    forecastApi: api.createForecastApi(client),
    getSnapshot: () => ({ status: "signed-in" }),
    subscribe: () => () => undefined,
  };
});
const useAuthMock = vi.hoisted(() =>
  vi.fn(() => ({
    status: "signed-in" as const,
    me: { session_id: "admin-session", role: "university_admin" },
  })),
);
vi.mock("../../../lib/useAuth", () => ({ useAuth: useAuthMock }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search,
    children,
    ...rest
  }: {
    to: string;
    search?: Record<string, string>;
    children: React.ReactNode;
  }) => (
    <a href={search ? `${to}?${new URLSearchParams(search).toString()}` : to} {...rest}>
      {children}
    </a>
  ),
}));

// The first request seeds ~4.7k chained grades (SHA-256 each): slow on a busy runner.
vi.setConfig({ testTimeout: 30_000 });
configure({ asyncUtilTimeout: 10_000 });

async function signInAsAdmin(): Promise<string> {
  const { demoFetch } = await import("../../../demo/mockApi");
  const { secretFor } = await import("../../../demo/accounts");
  const { currentCode } = await import("../../../demo/totp");
  const post = async (path: string, body: unknown) =>
    (await demoFetch(`https://nova.demo${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).then((r) => r.json())) as {
      challenge_token?: string;
      tokens?: { access_token: string };
    };
  const step1 = await post("/auth/login", {
    university: "demo",
    login: "demo.admin",
    password: "demo-password-2026",
  });
  const step2 = await post("/auth/login/totp", {
    challenge_token: step1.challenge_token,
    code: await currentCode(secretFor("demo.admin")),
  });
  return step2.tokens?.access_token ?? "";
}

// Same client as the mock above, to spy on its calls.
const spyApi = async () => (await import("../../../lib/authStore")).gradesApi;

beforeAll(async () => {
  session.token = await signInAsAdmin();
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetHomeEntrance();
});

describe("AdminHome", () => {
  it("shows the four blocks for the demo admin", async () => {
    renderWithProviders(<AdminHome />);

    for (const name of [
      "Целостность журнала оценок",
      "Вуз в цифрах",
      "Последние записи журнала",
      "Аудитории сейчас",
    ]) {
      expect(await screen.findByRole("heading", { level: 2, name })).toBeTruthy();
    }
    expect(await screen.findByText("Цепочка цела")).toBeTruthy();
    expect(await screen.findByText("Записей в журнале")).toBeTruthy();

    const records = await screen.findByRole("list", { name: "Последние изменения оценок" });
    const rows = within(records).getAllByRole("listitem");
    expect(rows).toHaveLength(6);
    // A class entered together is one row with a count, not one row per student.
    const batch = rows.find((row) => /^\d+ (оценка|оценки|оценок)/.test(row.textContent ?? ""));
    expect(batch).toBeTruthy();
    expect(batch?.querySelector("a")?.getAttribute("href")).toMatch(
      /^\/grades\?group=.+&subject=.+&term=.+&date=\d{4}-\d{2}-\d{2}$/,
    );
    expect(batch?.textContent).toMatch(/Средний балл \d+,\d/);
    expect(
      await screen.findByRole("img", { name: /^Занято \d+, скоро освободятся \d+/ }),
    ).toBeTruthy();
  });

  it("hides the integrity block for a role the backend never lets verify the chain (dean's office)", async () => {
    // Every component under AdminHome calls useAuth() itself, not just AdminHome once:
    // mockReturnValue (not Once) so the dean's-office role holds for the whole render.
    useAuthMock.mockReturnValue({
      status: "signed-in",
      me: { session_id: "dean-session", role: "dean_office" },
    });
    try {
      renderWithProviders(<AdminHome />);
      expect(await screen.findByRole("heading", { level: 2, name: "Вуз в цифрах" })).toBeTruthy();
      expect(screen.queryByText("Целостность журнала оценок")).toBeNull();
    } finally {
      useAuthMock.mockReturnValue({
        status: "signed-in",
        me: { session_id: "admin-session", role: "university_admin" },
      });
    }
  });

  it("links every tile and the block actions to a working screen", async () => {
    renderWithProviders(<AdminHome />);
    const hrefOf = async (name: RegExp) =>
      (await screen.findByRole("link", { name })).getAttribute("href");

    expect(await hrefOf(/^Группы/)).toBe("/students");
    expect(await hrefOf(/^Студенты/)).toBe("/students");
    expect(await hrefOf(/^Преподаватели/)).toBe("/schedule");
    expect(await hrefOf(/^Аудитории/)).toBe("/map");
    expect(await hrefOf(/^Открыть журнал$/)).toBe("/grades");
    expect(await hrefOf(/^Открыть карту$/)).toBe("/map");
  });

  it("counts real numbers: groups, students, teachers and rooms are above zero", async () => {
    renderWithProviders(<AdminHome />);
    const tile = async (name: RegExp) => {
      const link = await screen.findByRole("link", { name });
      return Number(link.querySelector(".sr-only")?.textContent?.replace(/\s/g, ""));
    };
    expect(await tile(/^Группы/)).toBeGreaterThan(0);
    expect(await tile(/^Студенты/)).toBeGreaterThan(0);
    expect(await tile(/^Преподаватели/)).toBeGreaterThan(0);
    expect(await tile(/^Аудитории/)).toBeGreaterThan(0);
  });

  it("checks the chain again on demand", async () => {
    const grades = await spyApi();
    const verify = vi.spyOn(grades, "verifyChain");
    renderWithProviders(<AdminHome />);
    await screen.findByText("Цепочка цела");
    expect(verify).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "Проверить снова" }));
    await waitFor(() => expect(verify).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: "Проверить снова" })).toBeTruthy();
    expect(screen.getByText("Цепочка цела")).toBeTruthy();
  });

  it("says where a broken chain breaks and warns about grades without a record", async () => {
    const grades = await spyApi();
    vi.spyOn(grades, "verifyChain").mockResolvedValue({
      ok: false,
      events: 4120,
      first_broken_seq: 77,
      unlogged_grades: 3,
    });
    renderWithProviders(<AdminHome />);
    expect(await screen.findByText("Цепочка нарушена")).toBeTruthy();
    expect(screen.getByText(/Первое расхождение на записи № 77/)).toBeTruthy();
    expect(screen.getByText(/Есть оценки, которых нет в журнале записей/)).toBeTruthy();
  });

  it("offers a retry when the chain cannot be read", async () => {
    const grades = await spyApi();
    vi.spyOn(grades, "verifyChain").mockRejectedValueOnce(new Error("down"));
    renderWithProviders(<AdminHome />);
    await userEvent.click(await screen.findByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Цепочка цела")).toBeTruthy();
  });

  it("shows an empty state with an action when the journal has no records", async () => {
    const grades = await spyApi();
    vi.spyOn(grades, "list").mockResolvedValue([]);
    renderWithProviders(<AdminHome />);
    expect(await screen.findByText("Записей пока нет")).toBeTruthy();
    const empty = screen.getByText("Записей пока нет").closest("section");
    const link = within(empty as HTMLElement).getByRole("link", { name: "Открыть журнал" });
    expect(link.getAttribute("href")).toBe("/grades");
  });
});
