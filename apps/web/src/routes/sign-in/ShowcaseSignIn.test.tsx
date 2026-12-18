import { describe, expect, it } from "vitest";
import { parseShowcaseLogins, parseShowcaseTotp } from "./ShowcaseSignIn";

describe("parseShowcaseLogins", () => {
  it("is empty without the variable, so a normal build shows no buttons", () => {
    expect(parseShowcaseLogins(undefined)).toEqual([]);
    expect(parseShowcaseLogins("")).toEqual([]);
  });

  it("reads role:login pairs in order, trimmed and lower-cased", () => {
    expect(parseShowcaseLogins(" student:St.X.01 , teacher:t.y")).toEqual([
      { role: "student", login: "st.x.01" },
      { role: "teacher", login: "t.y" },
    ]);
  });

  it("drops unknown roles and broken pairs, platform admin included", () => {
    expect(parseShowcaseLogins("platform_admin:root,curator:,nope,curator:c.z")).toEqual([
      { role: "curator", login: "c.z" },
    ]);
  });
});

describe("parseShowcaseTotp", () => {
  it("keeps base32 secrets by lower-cased login and drops anything else", () => {
    const secrets = parseShowcaseTotp("C.Volkov:abcd2345, bad:not-base32!, t.y:");
    expect([...secrets]).toEqual([["c.volkov", "ABCD2345"]]);
    expect(parseShowcaseTotp(undefined).size).toBe(0);
  });
});
