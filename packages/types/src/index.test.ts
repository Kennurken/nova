import { describe, expect, it } from "vitest";
import { isAtLeast, isLocale, isRole, LOCALES, ROLES, UNIVERSITY_ROLES } from "./index.js";

describe("locales", () => {
  it("has exactly Kazakh, Russian and English", () => {
    expect([...LOCALES]).toEqual(["kk", "ru", "en"]);
  });

  it("recognises only known locales", () => {
    expect(isLocale("kk")).toBe(true);
    expect(isLocale("de")).toBe(false);
    expect(isLocale(undefined)).toBe(false);
  });
});

describe("roles", () => {
  it("lists every role once", () => {
    expect(new Set(ROLES).size).toBe(ROLES.length);
    expect(ROLES).toHaveLength(UNIVERSITY_ROLES.length + 1);
  });

  it("recognises only known roles", () => {
    expect(isRole("curator")).toBe(true);
    expect(isRole("super_admin")).toBe(false);
    expect(isRole(42)).toBe(false);
  });

  it("orders university roles from junior to senior", () => {
    expect(isAtLeast("student", "student")).toBe(true);
    expect(isAtLeast("curator", "teacher")).toBe(true);
    expect(isAtLeast("teacher", "curator")).toBe(false);
    expect(isAtLeast("university_admin", "rectorate")).toBe(true);
  });

  it("never treats the platform admin as a university role", () => {
    for (const minimum of UNIVERSITY_ROLES) {
      expect(isAtLeast("platform_admin", minimum)).toBe(false);
    }
  });
});
