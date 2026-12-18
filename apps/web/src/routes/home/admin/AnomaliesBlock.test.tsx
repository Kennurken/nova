import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../test/render";
import { resetHomeEntrance } from "../entrance";
import { AnomaliesBlock } from "./AnomaliesBlock";

const { gradesApi, meRef } = vi.hoisted(() => ({
  gradesApi: { anomalies: vi.fn() },
  meRef: { current: { id: "me", session_id: "s", role: "rectorate" } },
}));
vi.mock("../../../lib/authStore", () => ({
  authApi: {},
  structureApi: {},
  gradesApi,
  studentsApi: {},
  profilesApi: {},
  ratingsApi: {},
  forecastApi: {},
  getSnapshot: () => ({ status: "signed-in", me: null }),
  subscribe: () => () => undefined,
}));
vi.mock("../../../lib/useAuth", () => ({
  useAuth: () => ({ status: "signed-in", me: meRef.current }),
}));

const BURST = {
  actor_id: "p1",
  actor_name: "Серикбаева Гульнар Амантаевна",
  actor_role: "university_admin",
  started_at: "2026-12-01T10:00:00Z",
  ended_at: "2026-12-01T10:08:00Z",
  changes: 12,
  students: 11,
  groups: 2,
  raised: 10,
  lowered: 2,
  avg_delta: 8.3,
  seqs: [101, 102, 103],
};

beforeEach(() => {
  vi.clearAllMocks();
  resetHomeEntrance();
  meRef.current = { id: "me", session_id: "s", role: "rectorate" };
});

describe("AnomaliesBlock", () => {
  it("is invisible to a role that may not verify the chain", async () => {
    gradesApi.anomalies.mockResolvedValue([BURST]);
    for (const role of ["dean_office", "platform_admin", "curator", "teacher", "student"]) {
      meRef.current = { id: "me", session_id: "s", role };
      const { container, unmount } = renderWithProviders(<AnomaliesBlock />);
      await vi.waitFor(() => expect(container.querySelector("section")).toBeNull());
      expect(gradesApi.anomalies).not.toHaveBeenCalled();
      unmount();
    }
  });

  it("renders nothing when there is nothing to report", async () => {
    gradesApi.anomalies.mockResolvedValue([]);
    const { container } = renderWithProviders(<AnomaliesBlock />);
    await vi.waitFor(() => {
      expect(gradesApi.anomalies).toHaveBeenCalledTimes(1);
      expect(container.querySelector("section")).toBeNull();
    });
  });

  it("shows a burst's actor, period, totals and drift to the rectorate", async () => {
    gradesApi.anomalies.mockResolvedValue([BURST]);
    renderWithProviders(<AnomaliesBlock />);
    expect(
      await screen.findByRole("heading", { name: "Подозрительные массовые правки" }),
    ).toBeTruthy();
    expect(screen.getByText("Серикбаева Гульнар Амантаевна, Админ вуза")).toBeTruthy();
    expect(screen.getByText("12")).toBeTruthy();
    expect(screen.getByText("+8,3")).toBeTruthy();
    expect(screen.getByText("Подняли 10, опустили 2")).toBeTruthy();
  });

  it("also shows for the university admin", async () => {
    meRef.current = { id: "me", session_id: "s", role: "university_admin" };
    gradesApi.anomalies.mockResolvedValue([BURST]);
    renderWithProviders(<AnomaliesBlock />);
    expect(
      await screen.findByRole("heading", { name: "Подозрительные массовые правки" }),
    ).toBeTruthy();
  });
});
