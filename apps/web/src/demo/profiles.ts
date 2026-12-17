/**
 * Student profiles of the demo mode (DF5), in memory: the same limits and the same hiding
 * of contacts as `services/api/app/api/profiles.py`. A reload brings the seeded ones back.
 */
import {
  ABOUT_MAX,
  normalizeContact,
  normalizeUrl,
  PROJECT_ABOUT_MAX,
  PROJECT_TITLE_MAX,
  PROJECTS_MAX,
  SERVICES,
  type ContactsOut,
  type ProjectOut,
} from "@nova/api-client";
import type { SeededProfile } from "./university";

interface Stored {
  about: string;
  contacts: ContactsOut;
  projects: ProjectOut[];
  photo: string | null;
}

const noContacts = (): ContactsOut => ({
  github: null,
  linkedin: null,
  telegram: null,
  whatsapp: null,
});
const blank = (): Stored => ({ about: "", contacts: noContacts(), projects: [], photo: null });

const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
const asText = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** The body as it would be stored, or null when the API would answer 422. */
function clean(body: Record<string, unknown>): Omit<Stored, "photo"> | null {
  const about = asText(body["about"]);
  if (about.length > ABOUT_MAX) return null;

  const contacts = noContacts();
  const given = asRecord(body["contacts"]);
  for (const service of SERVICES) {
    const contact = asRecord(given[service]);
    const text = asText(contact["value"]);
    if (text === "") continue;
    const value = normalizeContact(service, text);
    if (value === null) return null;
    contacts[service] = { value, public: contact["public"] === true };
  }

  const rows = Array.isArray(body["projects"]) ? (body["projects"] as unknown[]) : [];
  if (rows.length > PROJECTS_MAX) return null;
  const projects: ProjectOut[] = [];
  for (const row of rows.map(asRecord)) {
    const title = asText(row["title"]);
    const text = asText(row["about"]);
    const link = asText(row["url"]);
    const url = link === "" ? null : normalizeUrl(link);
    if (title === "" || title.length > PROJECT_TITLE_MAX) return null;
    if (text.length > PROJECT_ABOUT_MAX || (link !== "" && url === null)) return null;
    projects.push({ title, about: text, url });
  }
  return { about, contacts, projects };
}

export function createProfileStore(seeded: readonly SeededProfile[]) {
  const rows = new Map<string, Stored>(
    seeded.map(({ student_id, about, contacts, projects }) => [
      student_id,
      { about, contacts: { ...noContacts(), ...contacts }, projects, photo: null },
    ]),
  );
  const row = (id: string) => rows.get(id) ?? blank();

  return {
    /** `own`: hidden contacts are included. Nobody else learns that they exist. */
    read(id: string, own: boolean): Stored {
      const stored = row(id);
      if (own) return stored;
      const contacts = noContacts();
      for (const service of SERVICES) {
        const contact = stored.contacts[service];
        if (contact?.public) contacts[service] = contact;
      }
      return { ...stored, contacts };
    },
    save(id: string, body: Record<string, unknown>): boolean {
      const next = clean(body);
      if (next) rows.set(id, { ...row(id), ...next });
      return next !== null;
    },
    savePhoto(id: string, photo: string): string | null {
      if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(photo) || photo.length > 134_000) {
        return null;
      }
      rows.set(id, { ...row(id), photo });
      return photo;
    },
    removePhoto(id: string): void {
      rows.set(id, { ...row(id), photo: null });
    },
  };
}
