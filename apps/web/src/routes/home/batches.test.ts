import type { GradeEventOut, GradeOut } from "@nova/api-client";
import { describe, expect, it, vi } from "vitest";
import {
  buildEntries,
  groupRuns,
  loadEntries,
  MAX_HISTORY_CALLS,
  pluralForm,
  shortName,
} from "./batches";

let n = 0;
function grade(over: Partial<GradeOut> & { at: string }): GradeOut {
  n += 1;
  const { at, ...rest } = over;
  return {
    id: `g${n}`,
    student_id: `s${n}`,
    group_id: "grp",
    term_id: "t",
    subject_id: "sub",
    kind: "class",
    lesson_id: "l",
    held_on: "2026-12-07",
    points: 70,
    updated_at: `2026-12-07T${at}:00Z`,
    ...rest,
  };
}
const event = (
  seq: number,
  old: number | null,
  now: number,
  name = "Соколова Ирина",
): GradeEventOut =>
  ({
    seq,
    occurred_at: "",
    actor_id: "a",
    actor_name: name,
    actor_role: "teacher",
    old_points: old,
    new_points: now,
    reason: null,
  }) as GradeEventOut;

describe("groupRuns", () => {
  it("puts a whole class entered within minutes into one run", () => {
    const grades = ["10:20", "10:10", "10:00"].map((at) => grade({ at }));
    expect(groupRuns(grades).map((r) => r.length)).toEqual([3]);
  });

  it("splits on a different subject, group or date, even when interleaved", () => {
    const a1 = grade({ at: "10:20" });
    const b1 = grade({ at: "10:15", subject_id: "other" });
    const a2 = grade({ at: "10:10" });
    const c1 = grade({ at: "10:05", held_on: "2026-12-05" });
    expect(groupRuns([a1, b1, a2, c1]).map((r) => r.length)).toEqual([2, 1, 1]);
  });

  it("splits when the gap is more than 30 minutes, keeps exactly 30", () => {
    const edge = [grade({ at: "11:00" }), grade({ at: "10:30" })];
    expect(groupRuns(edge)).toHaveLength(1);
    const apart = [grade({ at: "11:01" }), grade({ at: "10:30" })];
    expect(groupRuns(apart)).toHaveLength(2);
  });
});

describe("buildEntries", () => {
  it("makes one batch with count, average and the actor of the newest grade", () => {
    const grades = [grade({ at: "10:20", points: 90 }), grade({ at: "10:10", points: 60 })];
    const events = new Map([[grades[0]?.id ?? "", [event(1, null, 90)]]]);
    const { entries, need } = buildEntries(grades, events);
    expect(need).toEqual([]);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      type: "batch",
      count: 2,
      average: 75,
      heldOn: "2026-12-07",
    });
    expect(entries[0]?.type === "batch" && entries[0].actor?.actor_name).toBe("Соколова Ирина");
  });

  it("splits a corrected grade out of its batch", () => {
    const fixed = grade({ at: "10:25", points: 80 });
    const rest = [grade({ at: "10:20" }), grade({ at: "10:10" })];
    const events = new Map<string, GradeEventOut[]>([
      [fixed.id, [event(1, null, 70), event(2, 70, 80)]],
      [rest[0]?.id ?? "", [event(3, null, 70)]],
    ]);
    const { entries } = buildEntries([fixed, ...rest], events);
    expect(entries.map((e) => e.type)).toEqual(["correction", "batch"]);
    expect(entries[0]).toMatchObject({ was: 70, now: 80 });
    expect(entries[1]).toMatchObject({ count: 2 });
  });

  it("asks for the history of what it has not seen and stops at the limit", () => {
    const grades = Array.from({ length: 10 }, (_, i) =>
      grade({ at: `${String(10 + i).padStart(2, "0")}:00`, subject_id: `x${i}` }),
    );
    const { entries, need } = buildEntries(grades, new Map(), 6);
    expect(entries).toHaveLength(6);
    expect(need).toHaveLength(6);
  });
});

describe("loadEntries", () => {
  it("fetches history only for the first grade of each batch, within the call budget", async () => {
    const grades = Array.from({ length: 40 }, (_, i) =>
      grade({ at: `10:${String(i + 10).padStart(2, "0")}`, subject_id: i < 30 ? "a" : "b" }),
    );
    const history = vi.fn().mockResolvedValue({ events: [event(1, null, 70)] });
    const entries = await loadEntries({ grades: { history } } as never, grades);
    expect(entries.length).toBeGreaterThan(0);
    expect(history.mock.calls.length).toBeLessThanOrEqual(MAX_HISTORY_CALLS);
    expect(history).toHaveBeenCalledTimes(2);
  });
});

describe("names and plurals", () => {
  it("shortens a name to surname and initials", () => {
    expect(shortName("Соколова Ирина Викторовна")).toBe("Соколова И. В.");
    expect(shortName("Абенов Ерлан")).toBe("Абенов Е.");
    expect(shortName("Admin")).toBe("Admin");
    expect(shortName(null)).toBeNull();
  });

  it("picks the plural form of the language", () => {
    expect(pluralForm("ru", 21)).toBe("one");
    expect(pluralForm("ru", 24)).toBe("few");
    expect(pluralForm("ru", 11)).toBe("many");
    expect(pluralForm("en", 1)).toBe("one");
    expect(pluralForm("kk", 5)).toBe("other");
  });
});
