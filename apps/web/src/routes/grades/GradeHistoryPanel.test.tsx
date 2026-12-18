import { fireEvent, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { GradeHistoryPanel, shortHash } from "./GradeHistoryPanel";

const { gradesApi, authSnapshot } = vi.hoisted(() => ({
  gradesApi: { history: vi.fn(), chainDrill: vi.fn() },
  // `useSyncExternalStore` requires a referentially stable snapshot; a fresh object
  // literal on every call would re-render forever.
  authSnapshot: { status: "signed-out" as const, me: null },
}));
// `useAuth` (via `ChainDrillBlock`) reads the same module: a signed-out snapshot keeps
// the drill block hidden here, same as a student would see on `/grades`.
vi.mock("../../lib/authStore", () => ({
  gradesApi,
  isDemo: false,
  getSnapshot: () => authSnapshot,
  subscribe: () => () => undefined,
}));

const H1 = "a".repeat(58) + "111111";
const H2 = "b".repeat(58) + "222222";

function event(seq: number, extra: Record<string, unknown>) {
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

const grade = {
  id: "g1",
  student_id: "s1",
  group_id: "gr1",
  term_id: "t1",
  subject_id: "sub1",
  kind: "class",
  lesson_id: "l1",
  held_on: "2026-12-01",
  points: 85,
  updated_at: "2026-12-01T10:05:00Z",
};

beforeEach(() => vi.clearAllMocks());

describe("GradeHistoryPanel", () => {
  it("shows each entry's link to the one before it when the hashes come back", async () => {
    gradesApi.history.mockResolvedValue({
      grade,
      intact: true,
      events: [
        event(1, { prev_hash: "0".repeat(64), hash: H1 }),
        event(2, { prev_hash: H1, hash: H2 }),
      ],
    });
    renderWithProviders(
      <GradeHistoryPanel
        gradeId="g1"
        studentName="Ахметов Алихан"
        dateLabel="01.12"
        onClose={() => {}}
      />,
    );
    expect(await screen.findByText("запись № 2 ссылается на № 1")).toBeTruthy();
    expect(screen.getByText(`${shortHash(H1)} → ${shortHash(H2)}`)).toBeTruthy();
  });

  it("shows no hashes to someone who may not verify the chain", async () => {
    gradesApi.history.mockResolvedValue({
      grade,
      intact: true,
      events: [event(1, { prev_hash: null, hash: null })],
    });
    renderWithProviders(
      <GradeHistoryPanel
        gradeId="g1"
        studentName="Ахметов Алихан"
        dateLabel="01.12"
        onClose={() => {}}
      />,
    );
    await screen.findByText("Цепочка аудита не нарушена");
    expect(screen.queryByText(/ссылается на/)).toBeNull();
  });
});

describe("shortHash", () => {
  it("says the history did not load, in place, and loads it again on retry", async () => {
    gradesApi.history
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ grade, intact: true, events: [event(1, {})] });
    const user = userEvent.setup();
    renderWithProviders(
      <GradeHistoryPanel
        gradeId="g1"
        studentName="Ахметов Алихан"
        dateLabel="01.12"
        onClose={() => {}}
      />,
    );
    await user.click(await screen.findByRole("button", { name: "Повторить" }));
    expect(gradesApi.history).toHaveBeenCalledTimes(2);
    await screen.findByText(/поставил/);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the first and last six hex digits", () => {
    expect(shortHash(H1)).toBe("aaaaaa…111111");
  });
});

describe("GradeHistoryPanel as a sheet", () => {
  it("is a dialog named after the student and date, closed by its button or Escape", async () => {
    gradesApi.history.mockResolvedValue({ grade, events: [event(1, {})], intact: true });
    const onClose = vi.fn();
    renderWithProviders(
      <GradeHistoryPanel
        gradeId="g1"
        studentName="Ахметова Асель"
        dateLabel="01.12"
        onClose={onClose}
      />,
    );
    const dialog = await screen.findByRole("dialog", { name: "История: Ахметова Асель, 01.12" });
    await userEvent.setup().click(screen.getByRole("button", { name: "Скрыть историю" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    onClose.mockClear();
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    // One close per panel: a second request while it leaves does nothing.
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes on Escape", () => {
    gradesApi.history.mockResolvedValue({ grade, events: [], intact: true });
    const onClose = vi.fn();
    renderWithProviders(
      <GradeHistoryPanel gradeId="g1" studentName="A" dateLabel="01.12" onClose={onClose} />,
    );
    fireEvent(
      screen.getByRole("dialog", { hidden: true }),
      new Event("cancel", { cancelable: true }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
