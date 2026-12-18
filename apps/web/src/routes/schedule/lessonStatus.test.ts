import type { LessonOut } from "@nova/api-client";
import { describe, expect, it } from "vitest";
import { lessonGaps, msToNextMinute, todayStatuses } from "./lessonStatus";

const at = (hhmm: string) => {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

const lesson = (id: string, starts_at: string, ends_at: string) =>
  ({ id, starts_at, ends_at }) as LessonOut;

const day = [
  lesson("b", "10:00", "11:20"),
  lesson("a", "08:30", "09:50"),
  lesson("c", "11:40", "13:00"),
  lesson("d", "14:00", "15:20"),
];

describe("today's lesson statuses", () => {
  it("marks the lesson on now and counts down to the next one", () => {
    const status = todayStatuses(day, at("10:30"));
    expect(status.get("a")).toEqual({ kind: "past" });
    expect(status.get("b")).toEqual({ kind: "current", until: "11:20" });
    expect(status.get("c")).toEqual({ kind: "next", inMinutes: 70 });
    expect(status.get("d")).toEqual({ kind: "later" });
  });

  it("in a break, the next lesson is the only one marked", () => {
    const status = todayStatuses(day, at("11:20"));
    expect(status.get("b")).toEqual({ kind: "past" });
    expect(status.get("c")).toEqual({ kind: "next", inMinutes: 20 });
  });

  it("the start minute is already 'on now', the end minute is not", () => {
    expect(todayStatuses(day, at("08:30")).get("a")?.kind).toBe("current");
    expect(todayStatuses(day, at("09:50")).get("a")?.kind).toBe("past");
  });

  it("before the first and after the last lesson", () => {
    expect(todayStatuses(day, at("07:00")).get("a")).toEqual({ kind: "next", inMinutes: 90 });
    expect([...todayStatuses(day, at("18:00")).values()].every((s) => s.kind === "past")).toBe(
      true,
    );
  });

  it("ticks on the minute", () => {
    expect(msToNextMinute(new Date(2026, 11, 7, 10, 30, 15, 500))).toBe(44_500);
    expect(msToNextMinute(new Date(2026, 11, 7, 10, 30, 0, 0))).toBe(60_000);
  });
});

describe("lessonGaps", () => {
  it("measures the break between each pair of lessons, not before the first or after the last", () => {
    const gaps = lessonGaps(day, null);
    expect(gaps).toEqual([
      { minutes: 10, current: false }, // a→b: 09:50–10:00
      { minutes: 20, current: false }, // b→c: 11:20–11:40
      { minutes: 60, current: false }, // c→d: 13:00–14:00
    ]);
  });

  it("marks the break that now falls in, never a lesson's own time", () => {
    expect(lessonGaps(day, at("11:30"))[1]).toEqual({ minutes: 20, current: true });
    expect(lessonGaps(day, at("11:20"))[1]?.current).toBe(true); // the break's own first minute
    expect(lessonGaps(day, at("11:40"))[1]?.current).toBe(false); // the next lesson's first minute
    expect(lessonGaps(day, at("10:30"))[1]?.current).toBe(false); // inside lesson "b", not a break
  });

  it("gives no gap for back-to-back or overlapping lessons", () => {
    const tight = [lesson("x", "08:30", "09:50"), lesson("y", "09:50", "11:10")];
    expect(lessonGaps(tight, null)).toEqual([null]);
    const overlapping = [lesson("x", "08:30", "10:00"), lesson("y", "09:50", "11:10")];
    expect(lessonGaps(overlapping, null)).toEqual([null]);
  });

  it("is empty for zero or one lesson", () => {
    expect(lessonGaps([], null)).toEqual([]);
    expect(lessonGaps([lesson("a", "08:30", "09:50")], null)).toEqual([]);
  });
});
