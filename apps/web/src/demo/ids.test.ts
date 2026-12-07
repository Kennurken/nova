import { describe, expect, it } from "vitest";
import { accountId, uuidFor } from "./ids";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("uuidFor", () => {
  it("is deterministic and valid-shaped", () => {
    expect(uuidFor("a")).toBe(uuidFor("a"));
    expect(uuidFor("a")).toMatch(UUID_RE);
  });

  it("gives distinct seeds distinct ids", () => {
    const ids = ["a", "b", "university:demo", "account:t.abenov", "account:t.abenov2"].map(uuidFor);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("accountId", () => {
  it("is stable per login and distinct across logins", () => {
    expect(accountId("t.abenov")).toBe(accountId("t.abenov"));
    expect(accountId("t.abenov")).not.toBe(accountId("st.se241.01"));
  });
});
