import type { ApiClient } from "./index.js";
import type { UnitRef } from "./students.js";

export type ContactService = "github" | "linkedin" | "telegram" | "whatsapp";

export interface ContactOut {
  value: string;
  public: boolean;
}

export type ContactsOut = Partial<Record<ContactService, ContactOut>>;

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
