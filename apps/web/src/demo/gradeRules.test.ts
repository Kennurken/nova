import { describe, expect, it } from "vitest";
import { classDays, hashParts, level, milestoneDay, milestonesDue, points } from "./gradeRules";

const RULES = {
  graded_share: 75,
  graded_types: ["practice", "lab"],
  midterm1_week: 8,
  midterm2_week: 15,
};
const STARTS = "2026-09-01";
const ENDS = "2026-12-31";

describe("demo grade rules", () => {
  it("hashes exactly like app/demo/grades.py (same values pinned in test_demo_grades.py)", () => {
    expect(hashParts("a")).toBe(444641715);
    expect(hashParts("st.se241.01", "ALG", "practice", "2026-10-06")).toBe(1591177230);
    expect(level("st.se241.01")).toBe(56);
    expect(level("st.se241.15")).toBe(37);
    expect(points("st.se241.01", "ALG", "practice", "2026-10-06")).toBe(47);
  });

  it("holds classes on their weekday and parity, lectures get no grades", () => {
    const lab = { weekday: 3, week_parity: "odd", lesson_type: "lab" };
    const days = classDays(RULES, lab, STARTS, ENDS, "2026-11-27");
    expect(days.length).toBeGreaterThan(5);
    for (const day of days) expect(new Date(`${day}T00:00:00Z`).getUTCDay()).toBe(3);
    const monday = { weekday: 1, week_parity: "all", lesson_type: "practice" };
    expect(classDays(RULES, monday, STARTS, ENDS, "2026-11-27")[0]).toBe("2026-09-07");
    const lecture = { weekday: 2, week_parity: "all", lesson_type: "lecture" };
    expect(classDays(RULES, lecture, STARTS, ENDS, "2026-11-27")).toEqual([]);
  });

  it("brings milestones due in order", () => {
    expect(milestonesDue(RULES, STARTS, ENDS, "2026-10-24")).toEqual([]);
    expect(milestonesDue(RULES, STARTS, ENDS, "2026-10-25")).toEqual(["midterm1"]);
    expect(milestonesDue(RULES, STARTS, ENDS, "2026-12-13")).toEqual(["midterm1", "midterm2"]);
    expect(milestonesDue(RULES, STARTS, ENDS, ENDS)).toEqual(["midterm1", "midterm2", "exam"]);
    expect(milestoneDay(RULES, STARTS, ENDS, "midterm2")).toBe("2026-12-13");
  });
});

describe("the demo university's grades", () => {
  it("are the ones seed-demo creates: grades_check from the Python export matches", async () => {
    const u = await import("./university");
    expect(u.gradesCheck(u.GRADES_UNTIL)).toEqual(u.GRADES_CHECK);
  });

  it("keep going up to yesterday, never before grades_until", async () => {
    const u = await import("./university");
    expect(u.demoGradesUntil("2026-11-01")).toBe(u.GRADES_UNTIL);
    expect(u.demoGradesUntil("2026-12-08")).toBe("2026-12-07");
  });
});
