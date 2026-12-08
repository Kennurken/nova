import { describe, expect, it } from "vitest";
import { shortNames } from "./names";

const m = (id: string, full_name: string | null, login: string | null = null) => ({
  id,
  full_name,
  login,
});

describe("shortNames", () => {
  it("gives surname and first initial", () => {
    const names = shortNames([m("a", "Ахметова Асель Ержановна"), m("b", "Smith John")]);
    expect(names.get("a")).toBe("Ахметова А.");
    expect(names.get("b")).toBe("Smith J.");
  });

  it("adds the patronymic initial only where two short forms clash", () => {
    const names = shortNames([
      m("a", "Ахметов Алихан Маратович"),
      m("b", "Ахметов Арман Серикович"),
      m("c", "Бекова Дана"),
    ]);
    expect(names.get("a")).toBe("Ахметов А. М.");
    expect(names.get("b")).toBe("Ахметов А. С.");
    expect(names.get("c")).toBe("Бекова Д.");
  });

  it("falls back to the full name when initials can't tell two people apart", () => {
    const names = shortNames([m("a", "Ким Ли"), m("b", "Ким Лана")]);
    expect(names.get("a")).toBe("Ким Ли");
    expect(names.get("b")).toBe("Ким Лана");
  });

  it("keeps a one-word name and uses the login without a name", () => {
    const names = shortNames([m("a", "Madonna"), m("b", null, "st.se241.07"), m("c", null)]);
    expect(names.get("a")).toBe("Madonna");
    expect(names.get("b")).toBe("st.se241.07");
    expect(names.get("c")).toBe("—");
  });
});
