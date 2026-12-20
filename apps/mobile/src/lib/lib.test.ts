import { ApiError, type GradeOut, type LessonOut, type TokenPair } from "@nova/api-client";
import { describe, expect, it, vi } from "vitest";
import { subjectRecords, weeklyAverages } from "./grades";
import { campusNow, educationWeek, floorOf, lessonsOn, nextLesson, progressOf } from "./time";
import { createTokens } from "./tokens";

const term = { starts_on: "2026-09-01", ends_on: "2026-12-27" };

const lesson = (id: string, weekday: number, starts: string, ends: string, parity = "all") =>
  ({
    id,
    weekday,
    starts_at: starts,
    ends_at: ends,
    week_parity: parity,
    subject: { id: `s-${id}`, code: id, name: id },
  }) as LessonOut;

describe("campus time", () => {
  it("counts the date by the university's clock, not the phone's", () => {
    expect(campusNow(new Date("2026-12-20T19:30:00Z"))).toEqual({ date: "2026-12-21", minute: 30 });
  });

  it("starts week 1 on the Monday before the term", () => {
    expect(educationWeek(term, "2026-09-06")).toEqual({ number: 1, parity: "odd" });
    expect(educationWeek(term, "2026-09-07")).toEqual({ number: 2, parity: "even" });
    expect(educationWeek(term, "2026-08-31")).toBeNull();
  });

  it("keeps only the lessons of the week's parity", () => {
    const all = [
      lesson("odd", 1, "08:30", "09:50", "odd"),
      lesson("even", 1, "08:30", "09:50", "even"),
    ];
    expect(lessonsOn(all, term, "2026-09-07").map((l) => l.id)).toEqual(["even"]);
  });

  it("finds the lesson on now, then the next one, then another day's", () => {
    const all = [
      lesson("a", 1, "08:30", "09:50"),
      lesson("b", 1, "10:00", "11:20"),
      lesson("c", 3, "08:30", "09:50"),
    ];
    const at = (minute: number) => nextLesson(all, term, { date: "2026-09-07", minute });
    expect(at(8 * 60 + 30)).toMatchObject({ lesson: { id: "a" }, current: true, offset: 0 });
    expect(at(9 * 60 + 50)).toMatchObject({ lesson: { id: "b" }, current: false, offset: 0 });
    expect(at(12 * 60)).toMatchObject({ lesson: { id: "c" }, current: false, offset: 2 });
    expect(nextLesson(all, term, { date: "2026-12-30", minute: 0 })).toBeNull();
  });

  it("clamps progress and reads the floor from the door", () => {
    const l = lesson("a", 1, "08:30", "09:50");
    expect([0, 8 * 60 + 70, 24 * 60].map((m) => progressOf(l, m))).toEqual([0, 0.5, 1]);
    expect(["204", "1204", "L1"].map(floorOf)).toEqual([2, 12, 1]);
  });
});

describe("grades", () => {
  const grade = (kind: string, held_on: string | null, points: number) =>
    ({ id: `${kind}${held_on}`, kind, held_on, points, subject_id: "s-a" }) as GradeOut;

  it("averages class grades by week and leaves milestones out", () => {
    const grades = [
      grade("class", "2026-09-01", 60),
      grade("class", "2026-09-02", 80),
      grade("exam", null, 10),
    ];
    expect(weeklyAverages(grades, term)).toEqual([{ week: 1, average: 70 }]);
  });

  it("lists a subject without grades too", () => {
    const records = subjectRecords(
      [grade("class", "2026-09-01", 60), grade("midterm1", null, 80)],
      [lesson("a", 1, "08:30", "09:50"), lesson("b", 2, "08:30", "09:50")],
      [],
    );
    expect(records.map((r) => [r.name, r.average, r.classes.length, r.milestones.length])).toEqual([
      ["a", 70, 1, 1],
      ["b", null, 0, 0],
    ]);
  });
});

describe("tokens", () => {
  const pair = (n: number): TokenPair => ({
    access_token: `access${n}`,
    refresh_token: `refresh${n}`,
    token_type: "bearer",
    expires_in: 900,
  });
  function setup(refresh: (token: string) => Promise<TokenPair>) {
    let saved: string | null = "refresh0";
    let clock = 0;
    const onRejected = vi.fn();
    const spy = vi.fn(refresh);
    const tokens = createTokens({
      store: { read: async () => saved, write: async (t) => void (saved = t) },
      refresh: spy,
      onRejected,
      now: () => clock,
    });
    return { tokens, spy, onRejected, saved: () => saved, pass: (ms: number) => (clock += ms) };
  }

  it("shares one refresh between simultaneous requests and renews before expiry", async () => {
    let n = 0;
    const s = setup(async () => pair(++n));
    expect(await Promise.all([s.tokens.get(), s.tokens.get()])).toEqual(["access1", "access1"]);
    expect(s.spy).toHaveBeenCalledTimes(1);
    s.pass(871_000);
    expect(await s.tokens.get()).toBe("access2");
    expect(s.spy).toHaveBeenLastCalledWith("refresh1");
  });

  it("stays signed in when offline, signs out when the server refuses", async () => {
    const offline = setup(async () => Promise.reject(new ApiError(0, "offline")));
    await expect(offline.tokens.get()).rejects.toThrow("offline");
    expect(offline.saved()).toBe("refresh0");
    expect(offline.onRejected).not.toHaveBeenCalled();

    const refused = setup(async () => Promise.reject(new ApiError(401, "no")));
    expect(await refused.tokens.get()).toBeNull();
    expect(refused.saved()).toBeNull();
    expect(refused.onRejected).toHaveBeenCalledOnce();
  });
});
