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

/**
 * Faithful port of `services/api/app/demo/data.py` — `GROUPS`, `STUDENTS_PER_GROUP`,
 * `student_login` and `_student_name` — so a student login here names the same person
 * the real `seed-demo` would, and the static demo and a locally-run API never disagree
 * about who's who. Only what the sign-in roster needs; `lessons`/`rooms`/`subjects`
 * stay in `data.py` until DEMO-U4/U9 read them.
 */
const GROUPS = ["SE-24-1", "SE-24-2", "SE-24-3"] as const;
const STUDENTS_PER_GROUP = 20;

const FIRST_NAMES: readonly (readonly [string, "м" | "ж"])[] = [
  ["Алихан", "м"],
  ["Аружан", "ж"],
  ["Даниял", "м"],
  ["Дана", "ж"],
  ["Ерасыл", "м"],
  ["Жансая", "ж"],
  ["Иван", "м"],
  ["Камила", "ж"],
  ["Мирас", "м"],
  ["Мадина", "ж"],
  ["Нурсултан", "м"],
  ["Сабина", "ж"],
  ["Тимур", "м"],
  ["Томирис", "ж"],
  ["Арсений", "м"],
  ["Алина", "ж"],
  ["Санжар", "м"],
  ["Асель", "ж"],
  ["Максим", "м"],
  ["Айша", "ж"],
];

const SURNAMES: readonly (readonly [string, string])[] = [
  ["Ахметов", "Ахметова"],
  ["Беков", "Бекова"],
  ["Волков", "Волкова"],
  ["Габдуллин", "Габдуллина"],
  ["Досмагамбетов", "Досмагамбетова"],
  ["Ермеков", "Ермекова"],
  ["Жумабаев", "Жумабаева"],
  ["Исаев", "Исаева"],
  ["Кенжебаев", "Кенжебаева"],
  ["Лебедев", "Лебедева"],
  ["Мухамеджанов", "Мухамеджанова"],
  ["Новиков", "Новикова"],
  ["Оспанов", "Оспанова"],
  ["Сериков", "Серикова"],
  ["Тулегенов", "Тулегенова"],
  ["Уалиев", "Уалиева"],
  ["Федоров", "Федорова"],
  ["Шарипов", "Шарипова"],
  ["Ыбыраев", "Ыбыраева"],
  ["Ким", "Ким"],
];

function at<T>(array: readonly T[], index: number): T {
  const value = array[index];
  if (value === undefined) throw new Error(`index ${index} out of bounds`);
  return value;
}

/** `student_login` in `data.py`: `SE-24-1`, 7 -> `st.se241.07`. */
export function studentLogin(group: string, number: number): string {
  return `st.${group.toLowerCase().replace(/-/g, "")}.${String(number).padStart(2, "0")}`;
}

/** `_student_name` in `data.py`. `index` is `group's position in GROUPS * 20 + n`. */
function studentName(index: number): string {
  const [first, gender] = at(FIRST_NAMES, index % FIRST_NAMES.length);
  const [male, female] = at(
    SURNAMES,
    (index * 7 + Math.floor(index / SURNAMES.length)) % SURNAMES.length,
  );
  return `${gender === "м" ? male : female} ${first}`;
}

function student(groupIndex: number, number: number): DemoAccount {
  const group = at(GROUPS, groupIndex);
  return {
    login: studentLogin(group, number),
    fullName: studentName(groupIndex * STUDENTS_PER_GROUP + (number - 1)),
    role: "student",
    groupCode: group,
    totpSecret: null,
    mustChangePassword: false,
  };
}

/**
 * A small roster for the live demo: real logins and names from `data.py`'s generator
 * above (cross-checked against `uv run python -m app.cli seed-demo --dry-run`-style
 * output on 2026-11-29), plus the two staff names copied verbatim from `SUBJECTS` and
 * `CURATOR` in that file. Not the full structure — lessons, rooms and the other two
 * groups belong to the screens that read them (DEMO-U2/U3/U4/U9).
 */
export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  staff("demo.admin", "Админ демо-университета", "university_admin"),
  staff("t.abenov", "Абенов Ерлан Маратович", "teacher"),
  staff("c.kassymova", "Касымова Сауле Нурлановна", "curator"),
  student(0, 1),
  student(0, 2),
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
