import { isAtLeast, type UniversityRole } from "@zofu/types";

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
function secretFor(login: string): string {
  let hash = 0;
  for (const char of login) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  let out = "";
  for (let i = 0; i < 32; i++) {
    hash = (hash * 1103515245 + 12345) >>> 0;
    out += BASE32_ALPHABET[hash % BASE32_ALPHABET.length];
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

function student(login: string, fullName: string, groupCode: string): DemoAccount {
  return { login, fullName, role: "student", groupCode, totpSecret: null, mustChangePassword: false };
}

/**
 * A small roster for the live demo, in the spirit of `services/api/app/demo/data.py`
 * (same university slug and naming) but not a copy: the full structure (all three
 * groups, lessons, rooms) belongs to the screens that read it (DEMO-U2/U3/U4/U9) and
 * is added there, not guessed here ahead of time.
 */
export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  staff("demo.admin", "Админ демо-университета", "university_admin"),
  staff("t.abenov", "Абенов Ерлан Маратович", "teacher"),
  staff("c.kassymova", "Касымова Сауле Нурлановна", "curator"),
  student("st.se241.01", "Ахметов Алихан", "SE-24-1"),
  student("st.se241.02", "Волкова Аружан", "SE-24-1"),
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
