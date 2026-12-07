import { describe, expect, it } from "vitest";
import { educationWeek, formatDayMonth, isoWeekday, occurrencesOf, weekStart } from "./weeks";

// Cross-checked against `services/api/app/structure/weeks.py`'s own functions:
// `education_week(date(2026,9,1), date(2026,12,31), date(...))` and `week_count`.
const STARTS = "2026-09-01"; // a Tuesday
const ENDS = "2026-12-31";

describe("educationWeek", () => {
  it("matches the Python implementation", () => {
    expect(educationWeek(STARTS, ENDS, "2026-09-01")).toEqual({ number: 1, parity: "odd" });
    expect(educationWeek(STARTS, ENDS, "2026-09-06")).toEqual({ number: 1, parity: "odd" });
    expect(educationWeek(STARTS, ENDS, "2026-09-07")).toEqual({ number: 2, parity: "even" });
    expect(educationWeek(STARTS, ENDS, "2026-09-08")).toEqual({ number: 2, parity: "even" });
    expect(educationWeek(STARTS, ENDS, "2026-11-12")).toEqual({ number: 11, parity: "odd" });
    expect(educationWeek(STARTS, ENDS, "2026-12-31")).toEqual({ number: 18, parity: "even" });
  });

  it("is null outside the term", () => {
    expect(educationWeek(STARTS, ENDS, "2027-01-01")).toBeNull();
    expect(educationWeek(STARTS, ENDS, "2026-08-31")).toBeNull();
  });
});

describe("isoWeekday / weekStart", () => {
  it("names Tuesday 2 and its Monday the day before", () => {
    expect(isoWeekday(STARTS)).toBe(2);
    expect(weekStart(STARTS)).toBe("2026-08-31");
  });
});

describe("occurrencesOf", () => {
  it("lists every Tuesday in the term for week_parity 'all'", () => {
    const dates = occurrencesOf(STARTS, ENDS, 2, "all");
    expect(dates[0]).toBe("2026-09-01");
    expect(dates.at(-1)).toBe("2026-12-29");
    for (const d of dates) expect(isoWeekday(d)).toBe(2);
    expect(dates).toHaveLength(18);
  });

  it("keeps only odd or even weeks for a lab's week_parity", () => {
    const odd = occurrencesOf(STARTS, ENDS, 2, "odd");
    const even = occurrencesOf(STARTS, ENDS, 2, "even");
    expect(odd).toHaveLength(9);
    expect(even).toHaveLength(9);
    for (const d of odd) expect(educationWeek(STARTS, ENDS, d)?.parity).toBe("odd");
    for (const d of even) expect(educationWeek(STARTS, ENDS, d)?.parity).toBe("even");
  });
});

describe("formatDayMonth", () => {
  it("formats day before month, independent of the browser's time zone", () => {
    expect(formatDayMonth("2026-11-12", "ru-RU")).toBe("12.11");
    expect(formatDayMonth("2026-01-05", "en-US")).toBe("01/05");
  });
});
