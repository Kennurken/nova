import { isAtLeast, type UniversityRole } from "@nova/types";

/** University slug the demo sign-in screen already defaults to (`CredentialsStep.tsx`). */
export const DEMO_UNIVERSITY = "demo";

/** One password for every seeded demo account, same spirit as `seed-demo` (DEMO-B1). */
export const DEMO_PASSWORD = "demo-password-2026";

export interface DemoAccount {
  login: string;
  fullName: string;
  role: UniversityRole;
  groupCode: string | null;
  /** `null`: TOTP is off and will stay off (students, group leaders). */
  totpSecret: string | null;
  /** True only for the one account that demonstrates onboarding (DEMO-U1's other steps). */
  mustChangePassword: boolean;
}

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** A stable, distinct-looking base32 secret derived from `login` — not for real secrecy. */
export function secretFor(login: string): string {
  // FNV-1a seeds a 32-bit xorshift: a plain LCG's low bits (an earlier version of this
  // function used `hash % 32` straight off one) cycle into a fixed point almost
  // immediately for short seeds, so every account got the identical "AAAA…A" secret.
  let state = 0x811c9dc5;
  for (let i = 0; i < login.length; i++) {
    state ^= login.charCodeAt(i);
    state = Math.imul(state, 0x01000193);
  }
  state >>>= 0;
  if (state === 0) state = 0x9e3779b9;

  let out = "";
  for (let i = 0; i < 32; i++) {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    out += BASE32_ALPHABET[state % BASE32_ALPHABET.length];
  }
  return out;
}

function staff(login: string, fullName: string, role: UniversityRole): DemoAccount {
  return {
    login,
    fullName,
    role,
    groupCode: null,
    totpSecret: isAtLeast(role, "teacher") ? secretFor(login) : null,
    mustChangePassword: false,
  };
}

/** `student_login` in `data.py`: `SE-24-1`, 7 -> `st.se241.07`. */
export function studentLogin(group: string, number: number): string {
  return `st.${group.toLowerCase().replace(/-/g, "")}.${String(number).padStart(2, "0")}`;
}

function student(login: string, fullName: string, groupCode: string): DemoAccount {
  return {
    login,
    fullName,
    role: "student",
    groupCode,
    totpSecret: null,
    mustChangePassword: false,
  };
}

/**
 * A small roster for the live demo: logins and names as `seed-demo` creates them
 * (`services/api/app/demo/data.py`). `accounts.test.ts` checks every one against the
 * fixture, so the static demo and a locally-run API never disagree about who's who.
 * Kept apart from the fixture so the sign-in screen doesn't pull the whole university.
 */
export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  staff("demo.admin", "Серикбаева Гульнар Амантаевна", "university_admin"),
  staff("t.abenov", "Абенов Ерлан Маратович", "teacher"),
  staff("c.kassymova", "Касымова Сауле Нурлановна", "curator"),
  student("st.se241.01", "Ахметова Асель", "SE-24-1"),
  student("st.se241.02", "Исаев Максим", "SE-24-1"),
  {
    // Shows the forced-change + enrolment steps already built in DEMO-U1 for anyone
    // asking "what happens for a brand-new teacher" during the demo.
    login: "t.new",
    fullName: "Новый преподаватель (демо онбординга)",
    role: "teacher",
    groupCode: null,
    totpSecret: null,
    mustChangePassword: true,
  },
];

export function findAccount(login: string): DemoAccount | undefined {
  const normalized = login.trim().toLowerCase();
  return DEMO_ACCOUNTS.find((a) => a.login === normalized);
}
