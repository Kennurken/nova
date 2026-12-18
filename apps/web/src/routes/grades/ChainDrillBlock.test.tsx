import type { GradeEventOut } from "@nova/api-client";
import { ApiError } from "@nova/api-client";
import { screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { ChainDrillBlock } from "./ChainDrillBlock";

const { gradesApi, meRef, demoRef } = vi.hoisted(() => ({
  gradesApi: { chainDrill: vi.fn() },
  meRef: { current: { id: "me", session_id: "s", role: "rectorate" } },
  demoRef: { current: false },
}));
vi.mock("../../lib/authStore", () => ({
  gradesApi,
  get isDemo() {
    return demoRef.current;
  },
}));
vi.mock("../../lib/useAuth", () => ({
  useAuth: () => ({ status: "signed-in", me: meRef.current }),
}));

function event(seq: number, extra: Partial<GradeEventOut> = {}): GradeEventOut {
  return {
    seq,
    occurred_at: "2026-12-01T10:00:00Z",
    actor_id: "p1",
    actor_name: "Абенов Ерлан Маратович",
    actor_role: "teacher",
    old_points: seq === 1 ? null : 70,
    new_points: seq === 1 ? 70 : 85,
    reason: null,
    ...extra,
  };
}

const EVENTS = [event(1), event(2)];

const DRILL_RESULT = {
  attack: "grade" as const,
  seq: 2,
  grade_id: "g1",
  points_before: 85,
  points_after: 100,
  checked_events: 2,
  grade_matches_log: true,
  first_broken_seq: 2,
  broken: { seq: 2, field: "hash" as const, stored: "a".repeat(64), expected: "b".repeat(64) },
  tip: { seq: 2, real_hash: "c".repeat(64), forged_hash: "d".repeat(64), matches: false },
  detected: true,
  caught_by: "hash" as const,
};

beforeEach(() => {
  vi.clearAllMocks();
  meRef.current = { id: "me", session_id: "s", role: "rectorate" };
  demoRef.current = false;
});

describe("ChainDrillBlock", () => {
  it("is invisible to roles that may not verify the chain", () => {
    for (const role of ["student", "teacher", "curator", "dean_office", "platform_admin"]) {
      meRef.current = { id: "me", session_id: "s", role };
      const { container, unmount } = renderWithProviders(<ChainDrillBlock events={EVENTS} />);
      expect(container.textContent).toBe("");
      unmount();
    }
  });

  it("is invisible when the grade has no history yet", () => {
    const { container } = renderWithProviders(<ChainDrillBlock events={[]} />);
    expect(container.textContent).toBe("");
  });

  it("shows no working button in demo mode, with an explanation instead", () => {
    demoRef.current = true;
    renderWithProviders(<ChainDrillBlock events={EVENTS} />);
    expect(screen.getByText("Попробуй подделать")).toBeTruthy();
    expect(screen.getByText(/доступна только на живом сервере/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Попробовать подделать" })).toBeNull();
  });

  it("sends the chosen event and attack, and shows what caught the forgery", async () => {
    gradesApi.chainDrill.mockResolvedValue(DRILL_RESULT);
    const user = userEvent.setup();
    renderWithProviders(<ChainDrillBlock events={EVENTS} />);

    await user.selectOptions(screen.getByLabelText("Какую запись подделать"), "1");
    await user.click(screen.getByLabelText("Запись и её хеш"));
    await user.click(screen.getByRole("button", { name: "Попробовать подделать" }));

    expect(gradesApi.chainDrill).toHaveBeenCalledWith({ seq: 1, attack: "event_rehash" });
    expect(await screen.findByText("Подделка поймана")).toBeTruthy();
    expect(screen.getByText("Не совпал хеш записи")).toBeTruthy();
    expect(screen.getByText("Разрыв на записи № 2")).toBeTruthy();
  });

  it("shows a friendly message on 422 nothing_to_forge", async () => {
    gradesApi.chainDrill.mockRejectedValue(
      new ApiError(422, "The forged points equal the real ones", "nothing_to_forge"),
    );
    const user = userEvent.setup();
    renderWithProviders(<ChainDrillBlock events={EVENTS} />);
    await user.click(screen.getByRole("button", { name: "Попробовать подделать" }));
    expect(await screen.findByText(/Эти баллы и так совпали бы с настоящими/)).toBeTruthy();
  });

  it("shows a generic message on any other failure", async () => {
    gradesApi.chainDrill.mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    renderWithProviders(<ChainDrillBlock events={EVENTS} />);
    await user.click(screen.getByRole("button", { name: "Попробовать подделать" }));
    expect(await screen.findByText("Не получилось проверить. Попробуйте ещё раз.")).toBeTruthy();
  });
});
