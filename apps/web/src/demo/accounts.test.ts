import { describe, expect, it } from "vitest";
import { DEMO_ACCOUNTS, findAccount, studentLogin } from "./accounts";

describe("studentLogin", () => {
  it("matches data.py's own example", () => {
    expect(studentLogin("SE-24-1", 7)).toBe("st.se241.07");
  });
});

// A person in the demo roster must be the same person `seed-demo` creates: the fixture
// (`university.json`, exported from `services/api/app/demo/data.py`) is the reference.
describe("roster matches the demo university", () => {
  it("has the name, role and group the fixture gives every account", async () => {
    const u = await import("./university");
    const people = new Map([...u.STAFF, ...u.STUDENTS].map((p) => [p.login, p] as const));
    for (const account of DEMO_ACCOUNTS) {
      if (account.login === "t.new") continue; // onboarding walk-through, demo mode only
      expect(findAccount(` ${account.login.toUpperCase()} `)).toBe(account);
      const person = people.get(account.login);
      expect(person?.full_name, account.login).toBe(account.fullName);
      if ("role" in (person ?? {})) expect((person as { role: string }).role).toBe(account.role);
      if (account.groupCode) {
        expect(u.groupById((person as { group_id: string }).group_id)?.code).toBe(
          account.groupCode,
        );
      }
    }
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
