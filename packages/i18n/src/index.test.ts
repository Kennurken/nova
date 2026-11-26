import { describe, expect, it } from "vitest";
import { flattenMessages, LOCALES, resources, translate } from "./index.js";

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("locale files", () => {
  const source = flattenMessages(resources.ru);

  it.each(LOCALES)("%s has the same keys as the Russian source", (locale) => {
    expect(Object.keys(flattenMessages(resources[locale])).sort()).toEqual(
      Object.keys(source).sort(),
    );
  });

  it.each(LOCALES)("%s has no empty strings", (locale) => {
    for (const [key, value] of Object.entries(flattenMessages(resources[locale]))) {
      expect(value.trim(), key).not.toBe("");
    }
  });

  it.each(LOCALES)("%s keeps the same placeholders", (locale) => {
    const messages = flattenMessages(resources[locale]);
    for (const [key, value] of Object.entries(source)) {
      expect(placeholders(messages[key] ?? ""), key).toEqual(placeholders(value));
    }
  });
});

describe("translate", () => {
  it("returns the string in the requested language", () => {
    expect(translate("ru", "action.signIn")).toBe("Войти");
    expect(translate("kk", "action.signIn")).toBe("Кіру");
    expect(translate("en", "action.signIn")).toBe("Sign in");
  });

  it("fills placeholders and keeps unknown ones visible", () => {
    expect(translate("en", "greeting", { name: "Aruzhan" })).toBe("Hello, Aruzhan!");
    expect(translate("en", "greeting")).toBe("Hello, {name}!");
  });
});
