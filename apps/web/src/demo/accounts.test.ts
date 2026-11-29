import { describe, expect, it } from "vitest";
import { DEMO_ACCOUNTS, findAccount, studentLogin } from "./accounts";

describe("studentLogin", () => {
  it("matches data.py's own example", () => {
    expect(studentLogin("SE-24-1", 7)).toBe("st.se241.07");
  });
});

// Every pair cross-checked against `services/api/app/demo/data.py`'s own generator:
// `uv run python -c "from app.demo import data; print(data._student_name(0))"` and so
// on. A student in the demo roster must be the same person `seed-demo` would create —
// a mismatch here means the static demo and a locally-run API disagree about who's who.
describe("roster matches data.py", () => {
  it("has the right name for every student it includes", () => {
    const names = Object.fromEntries(
      DEMO_ACCOUNTS.filter((a) => a.role === "student").map((a) => [a.login, a.fullName]),
    );
    expect(names).toEqual({
      "st.se241.01": "Ахметов Алихан",
      "st.se241.02": "Исаева Аружан",
    });
  });

  it("has the staff names copied verbatim from SUBJECTS and CURATOR", () => {
    expect(findAccount("t.abenov")?.fullName).toBe("Абенов Ерлан Маратович");
    expect(findAccount("c.kassymova")?.fullName).toBe("Касымова Сауле Нурлановна");
  });
});

// Regression guard: an earlier version of `secretFor` took the low bits of a plain
// LCG, which collapse to a fixed point almost immediately — every account ended up
// with the same "AAAA…A" secret.
describe("secretFor", () => {
  it("gives every TOTP-enabled account a distinct secret", () => {
    const secrets = DEMO_ACCOUNTS.filter((a) => a.totpSecret).map((a) => a.totpSecret);
    expect(new Set(secrets).size).toBe(secrets.length);
    for (const secret of secrets) expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  });
});
