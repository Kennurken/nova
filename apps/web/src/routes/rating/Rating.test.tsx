import type { RatingEntry } from "@nova/api-client";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { validateRatingSearch } from "./links";
import { Rating } from "./Rating";

const { api } = vi.hoisted(() => ({
  api: {
    structure: { listTerms: vi.fn(), listGroups: vi.fn() },
    ratings: { group: vi.fn() },
  },
}));
vi.mock("../../lib/authStore", () => ({
  authApi: {},
  structureApi: api.structure,
  gradesApi: {},
  studentsApi: {},
  profilesApi: {},
  ratingsApi: api.ratings,
  forecastApi: {},
  getSnapshot: () => ({ status: "signed-in" }),
  subscribe: () => () => undefined,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    children,
  }: {
    to: string;
    params?: { studentId: string };
    children: ReactNode;
  }) => <a href={to.replace("$studentId", params?.studentId ?? "")}>{children}</a>,
}));

const row = (id: string, place: number | null, average: number | null, over = {}): RatingEntry => ({
  student_id: id,
  full_name: `Студент ${id}`,
  place,
  average,
  podium: place !== null && place <= 3 && (average ?? 0) >= 50,
  attention: average !== null && average < 50,
  hidden: false,
  photo: null,
  ...over,
});
const rating = (entries: RatingEntry[]) => ({
  group_id: "g1",
  group_code: "SE-24-1",
  term_id: "fall",
  min_grades: 3,
  attention_below: 50,
  entries,
});

beforeEach(() => {
  vi.clearAllMocks();
  api.structure.listGroups.mockResolvedValue([
    {
      id: "g1",
      code: "SE-24-1",
      department_id: "d",
      curator: null,
      admission_year: null,
      course: null,
    },
    {
      id: "g2",
      code: "SE-24-2",
      department_id: "d",
      curator: null,
      admission_year: null,
      course: null,
    },
  ]);
  api.structure.listTerms.mockResolvedValue([
    { id: "spring", name: "Весна", week: null },
    { id: "fall", name: "Осень", week: { number: 15, parity: "odd" } },
  ]);
});

describe("Rating for the staff", () => {
  it("puts three on the podium and marks an average below the line in the list", async () => {
    api.ratings.group.mockResolvedValue(
      rating([
        row("A", 1, 91.5),
        row("B", 2, 88),
        row("C", 3, 80),
        row("D", 4, 60),
        row("E", 5, 41),
      ]),
    );
    renderWithProviders(<Rating />);
    const podium = await screen.findByRole("list", { name: "Первые места" });
    expect(
      within(podium)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Студент A", "Студент B", "Студент C"]);
    expect(within(podium).getByText("91,5")).toBeTruthy();
    expect(api.ratings.group).toHaveBeenCalledWith("g1", "fall");
    const last = screen.getByRole("link", { name: "Студент E" }).closest("li");
    expect(last?.parentElement?.tagName).toBe("OL");
    expect(screen.getByRole("heading", { level: 2, name: "Первые места" })).toBeTruthy();
    expect(last?.textContent).toContain("Внимание");
    expect(screen.getAllByText("Внимание")).toHaveLength(1);
    expect(screen.getByText("Средний ниже 50: 1")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Студент E" }).getAttribute("href")).toBe(
      "/students/E",
    );
  });

  it("gives the first three their awards and everyone an avatar with the bought frame", async () => {
    api.ratings.group.mockResolvedValue(
      rating([
        row("A", 1, 91),
        row("B", 2, 88),
        row("C", 3, 80, { frame: "frame.gold" }),
        row("D", 4, 60, { frame: "frame.silver" }),
        row("E", 5, 58),
      ]),
    );
    const { container } = renderWithProviders(<Rating />);
    const item = async (id: string) =>
      (await screen.findByRole("link", { name: `Студент ${id}` })).closest("li");
    const award = async (id: string) =>
      (await item(id))?.querySelector("[data-award]")?.getAttribute("data-award");
    expect(await award("A")).toBe("1");
    expect(await award("B")).toBe("2");
    expect(await award("C")).toBe("3");
    expect(await award("D")).toBeUndefined();
    expect(container.querySelectorAll("[data-award]")).toHaveLength(3);
    expect((await item("C"))?.innerHTML).toContain("--color-gold)");
    expect((await item("D"))?.innerHTML).toContain("--color-silver)");
    // An answer without `frame` (an older API) is a plain avatar, not a failure.
    expect((await item("E"))?.textContent).toContain("СE");
  });

  it("lays the art of the worn theme under the row, the step and the own place", async () => {
    api.ratings.group.mockResolvedValue(
      rating([
        row("A", 1, 91, { theme: "theme.cosmos" }),
        row("B", 2, 88, { theme: "theme.aurora" }),
        row("C", 2, 88),
        row("D", 4, 44, { theme: "theme.forest" }),
        row("E", 5, 42, { theme: "theme.gone" }),
        row("F", 6, 41),
      ]),
    );
    const { unmount } = renderWithProviders(<Rating />);
    const item = async (id: string) =>
      (await screen.findByRole("link", { name: `Студент ${id}` })).closest("li") as HTMLElement;
    const themed = await item("D");
    expect(themed.style.backgroundImage).toContain("forest");
    // Dark ground in both themes of the site, and the red mark on a ground of its own.
    expect(themed.dataset["theme"]).toBe("dark");
    expect(within(themed).getByText("Внимание").className).toContain("bg-surface");
    // An unknown theme and an answer without the field (an older API) are plain rows.
    for (const id of ["E", "F"]) {
      expect((await item(id)).style.backgroundImage).toBe("");
      expect((await item(id)).dataset["theme"]).toBeUndefined();
    }
    expect(screen.getByTestId("step-1").style.backgroundImage).toContain("cosmos");
    // Two people share the second step: it is nobody's.
    expect(screen.getByTestId("step-2").style.backgroundImage).toBe("");
    unmount();
    renderWithProviders(<Rating studentId="D" />);
    const own = await screen.findByRole("region", { name: "Ваше место" });
    expect(own.style.backgroundImage).toContain("forest");
  });

  it("gives no award for a place below the podium line", async () => {
    api.ratings.group.mockResolvedValue(rating([row("A", 1, 45), row("B", 2, 40)]));
    const { container } = renderWithProviders(<Rating />);
    await screen.findByRole("link", { name: "Студент A" });
    expect(container.querySelectorAll("[data-award]")).toHaveLength(0);
  });

  it("keeps equal averages on one step", async () => {
    api.ratings.group.mockResolvedValue(
      rating([row("A", 1, 90), row("B", 1, 90), row("C", 3, 80)]),
    );
    renderWithProviders(<Rating />);
    const podium = await screen.findByRole("list", { name: "Первые места" });
    expect(podium.children).toHaveLength(2);
    expect(within(podium).getAllByRole("link")).toHaveLength(3);
  });

  it("changes the group and reports it for the address", async () => {
    api.ratings.group.mockResolvedValue(rating([row("A", 1, 90)]));
    const onSelectionChange = vi.fn();
    renderWithProviders(<Rating onSelectionChange={onSelectionChange} />);
    await userEvent.selectOptions(await screen.findByLabelText("Группа"), "g2");
    expect(onSelectionChange).toHaveBeenLastCalledWith({ group: "g2" });
    expect(api.ratings.group).toHaveBeenLastCalledWith("g2", "fall");
  });

  it("says why there is no rating, and retries a failure", async () => {
    api.ratings.group.mockRejectedValueOnce(new Error("offline"));
    api.ratings.group.mockResolvedValue(rating([row("A", null, null)]));
    renderWithProviders(<Rating />);
    await userEvent.click(await screen.findByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Рейтинга пока нет")).toBeTruthy();
  });
});

describe("Rating for a student", () => {
  it("shows the own place and mark, and only names of the hidden", async () => {
    api.ratings.group.mockResolvedValue(
      rating([row("A", 1, 91), row("me", 5, 42), row("Z", null, null, { hidden: true })]),
    );
    renderWithProviders(<Rating studentId="me" />);
    const own = await screen.findByRole("region", { name: "Ваше место" });
    expect(own.textContent).toContain("5 из 3");
    expect(within(own).getByText("Внимание")).toBeTruthy();
    const hidden = screen.getByRole("link", { name: "Студент Z" }).closest("li");
    // The name and the initials on the avatar, nothing that tells a result.
    expect(hidden?.textContent).toBe("СZСтудент Z");
    // No places in this list, so it must not be announced as a numbered one.
    expect(hidden?.parentElement?.tagName).toBe("UL");
    expect(screen.queryByLabelText("Группа")).toBeNull();
  });
});

describe("validateRatingSearch", () => {
  it("keeps non-empty ids only", () => {
    expect(validateRatingSearch({ group: "g", term: "", x: 1 })).toEqual({ group: "g" });
    expect(validateRatingSearch({ group: 5 })).toEqual({});
  });
});
