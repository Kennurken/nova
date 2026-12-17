import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ContactService } from "./profiles.js";
import { contactUrl, normalizeContact, normalizeUrl } from "./contacts.js";

/** Shared with `services/api/tests/test_profile_rules.py`: one set of cases for both. */
const dataPath = fileURLToPath(
  new URL("../../../services/api/tests/data/contacts.json", import.meta.url),
);
const cases = JSON.parse(readFileSync(dataPath, "utf-8")) as {
  valid: [ContactService, string, string][];
  invalid: [ContactService, string][];
  valid_urls: [string, string][];
  invalid_urls: string[];
};

describe("normalizeContact", () => {
  it.each(cases.valid)("%s %j -> %j", (service, text, handle) => {
    expect(normalizeContact(service, text)).toBe(handle);
    expect(normalizeContact(service, handle)).toBe(handle);
  });

  it.each(cases.invalid)("%s %j is refused", (service, text) => {
    expect(normalizeContact(service, text)).toBeNull();
  });
});

describe("contactUrl", () => {
  it("builds the link from the handle and cannot leave the service", () => {
    expect(contactUrl("whatsapp", "77001234567")).toBe("https://wa.me/77001234567");
    expect(new URL(contactUrl("github", "../@evil.example")).host).toBe("github.com");
  });
});

describe("normalizeUrl", () => {
  it.each(cases.valid_urls)("%j -> %j", (text, url) => {
    expect(normalizeUrl(text)).toBe(url);
  });

  it.each([...cases.invalid_urls, "https://e.com/" + "a".repeat(300)])("%j is refused", (text) => {
    expect(normalizeUrl(text)).toBeNull();
  });
});
