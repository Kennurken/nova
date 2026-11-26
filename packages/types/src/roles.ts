/**
 * Roles inside one university, from junior to senior (docs/PRODUCT.md).
 * The order is the hierarchy: a later role is senior to an earlier one.
 */
export const UNIVERSITY_ROLES = [
  "student",
  "group_leader",
  "teacher",
  "curator",
  "dean_office",
  "rectorate",
  "university_admin",
] as const;

export type UniversityRole = (typeof UNIVERSITY_ROLES)[number];

/**
 * The platform admin connects universities and watches system health.
 * It stands outside the university hierarchy on purpose: it has no access
 * to grades or to students' personal data (docs/DECISIONS.md, 2026-11-12).
 */
export const PLATFORM_ADMIN = "platform_admin";

export type PlatformRole = typeof PLATFORM_ADMIN;

export type Role = UniversityRole | PlatformRole;

export const ROLES: readonly Role[] = [...UNIVERSITY_ROLES, PLATFORM_ADMIN];

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export function isUniversityRole(role: Role): role is UniversityRole {
  return role !== PLATFORM_ADMIN;
}

/**
 * True when `role` is `minimum` or senior to it inside a university.
 * Always false for the platform admin, so a hierarchy check can never
 * hand it university data.
 *
 * This is a UI convenience only. The API checks rights on every request.
 */
export function isAtLeast(role: Role, minimum: UniversityRole): boolean {
  if (!isUniversityRole(role)) return false;
  return UNIVERSITY_ROLES.indexOf(role) >= UNIVERSITY_ROLES.indexOf(minimum);
}
