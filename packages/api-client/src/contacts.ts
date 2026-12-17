import type { ContactService } from "./profiles.js";

/**
 * The same contact rules as `services/api/app/profiles/contacts.py`, for the profile
 * form and the demo mode: a link, an `@handle` or a bare name in, the stored handle out,
 * or `null` when the text is not a valid one. `tests/data/contacts.json` (read by
 * `contacts.test.ts`) is shared with the Python tests, so the two cannot drift apart.
 */

export const SERVICES: readonly ContactService[] = ["github", "linkedin", "telegram", "whatsapp"];
export const CONTACT_MAX = 200;
export const URL_MAX = 300;

const PREFIXES: Record<ContactService, RegExp> = {
  github: /^(?:https?:\/\/)?(?:www\.)?github\.com\//i,
  linkedin: /^(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\//i,
  telegram: /^(?:https?:\/\/)?(?:t\.me|telegram\.me)\//i,
  whatsapp: /^(?:https?:\/\/)?wa\.me\//i,
};
// Python's `\w` is Unicode-aware (any letter, digit or underscore), so a LinkedIn slug
// of Cyrillic letters must match here too; `\p{L}` covers Unicode letters JS's `\w` does not.
const WORD = String.raw`[\p{L}\p{N}_-]`;
const HANDLES: Record<ContactService, RegExp> = {
  github: /^[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}$/,
  linkedin: new RegExp(`^${WORD}{3,100}$`, "u"),
  telegram: /^[A-Za-z][A-Za-z0-9_]{4,31}$/,
  whatsapp: /^[1-9][0-9]{9,14}$/,
};

/** The handle in `text` for `service`, or `null` when there is no valid one. */
export function normalizeContact(service: ContactService, text: string): string | null {
  let value = text.trim().replace(PREFIXES[service], "");
  if (service === "whatsapp") {
    value = value.replace(/[\s()+.-]/g, "");
    if (value.length === 11 && value.startsWith("8")) value = "7" + value.slice(1);
  } else {
    value = (value.split(/[/?#]/)[0] ?? "").replace(/^@/, "");
    if (service === "linkedin") {
      try {
        value = decodeURIComponent(value);
      } catch {
        return null;
      }
    }
  }
  return HANDLES[service].test(value) ? value : null;
}

const LINKS: Record<ContactService, string> = {
  github: "https://github.com/",
  linkedin: "https://www.linkedin.com/in/",
  telegram: "https://t.me/",
  whatsapp: "https://wa.me/",
};

/** The address of a stored handle: always one of the four services, nothing else. */
export function contactUrl(service: ContactService, handle: string): string {
  return LINKS[service] + encodeURIComponent(handle);
}

const HOST_RE = /^(?:[\w-]+\.)+[^\W\d_][\w-]+$/;

/** A project link: http(s) with a real host name, `https://` added when missing. */
export function normalizeUrl(text: string): string | null {
  let value = text.trim();
  if (!/^[a-z][a-z0-9+.-]*:/i.test(value) || /^[^/:]+:\d/.test(value)) value = "https://" + value;
  if (value.length > URL_MAX || /[\s\\<>"]/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username) return null;
  return HOST_RE.test(url.hostname) ? value : null;
}
