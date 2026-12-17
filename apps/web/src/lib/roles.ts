import type { Role } from "@nova/types";

/** The people who study: they see their own grades and their own group, nobody else's. */
export function isStudent(role: Role | undefined): boolean {
  return role === "student" || role === "group_leader";
}
