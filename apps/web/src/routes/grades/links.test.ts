import { describe, expect, it } from "vitest";
import { validateScheduleSearch, scheduleSearch } from "../schedule/links";
import { studentsSearch, validateStudentsSearch } from "../students/links";
import { journalSearch, validateJournalSearch } from "./links";

describe("deep link search", () => {
  it("keeps good journal values and drops bad ones", () => {
    expect(
      validateJournalSearch({ group: "g1", subject: "", term: 5, date: "2026-12-01", x: 1 }),
    ).toEqual({ group: "g1", term: "5", date: "2026-12-01" });
    expect(validateJournalSearch({ date: "yesterday", group: {} })).toEqual({});
    expect(journalSearch({ group: "g1", date: "1.12.2026" })).toEqual({ group: "g1" });
  });

  it("validates students and schedule", () => {
    expect(validateStudentsSearch({ group: "g1" })).toEqual({ group: "g1" });
    expect(validateStudentsSearch({ group: [] })).toEqual({});
    expect(studentsSearch({})).toEqual({});
    expect(validateStudentsSearch({ group: "all", student: 7 })).toEqual({
      group: "all",
      student: "7",
    });
    expect(studentsSearch({ group: "", student: "s1" })).toEqual({ student: "s1" });
    expect(validateScheduleSearch({ group: "g1", week: "3" })).toEqual({ group: "g1", week: 3 });
    expect(validateScheduleSearch({ week: 0 })).toEqual({});
    expect(validateScheduleSearch({ week: 1.5 })).toEqual({});
    expect(scheduleSearch({ week: 4 })).toEqual({ week: 4 });
  });
});
