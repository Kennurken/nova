import {
  normalizeContact,
  normalizeUrl,
  SERVICES,
  type ContactService,
  type ProfileIn,
  type ProfileOut,
} from "@nova/api-client";

/** The profile as it stands in the form: plain text, nothing checked yet. */
export interface Draft {
  about: string;
  contacts: Record<ContactService, { value: string; public: boolean }>;
  projects: DraftProject[];
}

export interface DraftProject {
  /** Identifies the row while others are added and removed. Never sent. */
  key: number;
  title: string;
  about: string;
  url: string;
}

/** Fields with something to fix: `github`, `title-<key>`, `url-<key>`. */
export type DraftErrors = ReadonlySet<string>;

export function draftOf(profile: ProfileOut): Draft {
  const contact = (service: ContactService) => {
    const given = profile.contacts[service];
    const value = given?.value ?? "";
    return {
      // A bare row of digits is hard to proofread.
      value: service === "whatsapp" && value ? `+${value}` : value,
      public: given?.public ?? false,
    };
  };
  return {
    about: profile.about,
    contacts: {
      github: contact("github"),
      linkedin: contact("linkedin"),
      telegram: contact("telegram"),
      whatsapp: contact("whatsapp"),
    },
    projects: profile.projects.map((project, key) => ({ ...project, key, url: project.url ?? "" })),
  };
}

const isBlank = (project: DraftProject) =>
  !project.title.trim() && !project.about.trim() && !project.url.trim();

/** The request body, or the fields to fix. An untouched empty project is just dropped. */
export function checkDraft(draft: Draft): { body: ProfileIn } | { errors: DraftErrors } {
  const errors = new Set<string>();
  const contacts: ProfileIn["contacts"] = {};
  for (const service of SERVICES) {
    const { value, public: shown } = draft.contacts[service];
    if (!value.trim()) continue;
    const handle = normalizeContact(service, value);
    if (handle === null) errors.add(service);
    else contacts[service] = { value: handle, public: shown };
  }
  const projects = draft.projects
    .filter((project) => !isBlank(project))
    .map(({ key, title, about, url }) => {
      const link = url.trim() ? normalizeUrl(url) : null;
      if (!title.trim()) errors.add(`title-${key}`);
      if (url.trim() && link === null) errors.add(`url-${key}`);
      return { title: title.trim(), about: about.trim(), url: link };
    });
  if (errors.size > 0) return { errors };
  return { body: { about: draft.about.trim(), contacts, projects } };
}
