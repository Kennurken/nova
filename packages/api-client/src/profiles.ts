import type { ApiClient } from "./index.js";
import type { CosmeticsOut } from "./shop.js";
import type { UnitRef } from "./students.js";

/** Limits of `services/api/app/api/profiles.py`, for the form. */
export const ABOUT_MAX = 500;
export const PROJECTS_MAX = 6;
export const PROJECT_TITLE_MAX = 80;
export const PROJECT_ABOUT_MAX = 300;

export type ContactService = "github" | "linkedin" | "telegram" | "whatsapp";

export interface ContactOut {
  value: string;
  public: boolean;
}

/** Null: no such contact, or the student keeps it hidden. */
export type ContactsOut = Record<ContactService, ContactOut | null>;

export interface ProjectOut {
  title: string;
  about: string;
  url: string | null;
}

/** A student's profile (DF5), as `/students/{id}/profile` and `/students/me/profile` answer. */
export interface ProfileOut {
  student_id: string;
  full_name: string | null;
  group_code: string | null;
  course: number | null;
  department: UnitRef | null;
  faculty: UnitRef | null;
  about: string;
  /** A JPEG data URL, or null without a photo. */
  photo: string | null;
  contacts: ContactsOut;
  projects: ProjectOut[];
  /** What the student wears from the shop (DF7): shown to everyone who sees the profile. */
  cosmetics: CosmeticsOut;
}

export interface ContactIn {
  value: string;
  public?: boolean;
}

export type ContactsIn = Partial<Record<ContactService, ContactIn | null>>;

export interface ProjectIn {
  title: string;
  about?: string;
  url?: string | null;
}

export interface ProfileIn {
  about?: string;
  contacts?: ContactsIn;
  projects?: ProjectIn[];
}

/** Typed calls for `/students/{id}/profile` and `/students/me/photo` (DF5). */
export function createProfilesApi(client: ApiClient) {
  return {
    /** My own profile, with the contacts I keep hidden from everyone else. */
    me: () => client.get<ProfileOut>("/students/me/profile"),
    /** Replaces about, contacts and projects whole; a field left out clears it. */
    save: (body: ProfileIn) => client.put<ProfileOut>("/students/me/profile", body),
    // `photo` is a JPEG data URL, already cropped to a square.
    savePhoto: (photo: string) => client.put<{ photo: string }>("/students/me/photo", { photo }),
    removePhoto: () => client.delete<undefined>("/students/me/photo"),
    /** A student's profile without the contacts they have not shown; 404 if not visible to me. */
    get: (studentId: string) => client.get<ProfileOut>(`/students/${studentId}/profile`),
  };
}

export type ProfilesApi = ReturnType<typeof createProfilesApi>;
