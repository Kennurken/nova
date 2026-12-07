import type { ApiClient } from "./index.js";

export type PilotContactRole = "rectorate" | "it" | "dean_office" | "curator" | "other";

/** `PilotRequestIn` in `services/api/app/api/leads.py` (DEMO-B5). */
export interface PilotRequestIn {
  university_name: string;
  city: string;
  website?: string | null;
  contact_name: string;
  contact_role: PilotContactRole;
  email: string;
  phone?: string | null;
  comment?: string | null;
  language: "kk" | "ru" | "en";
  /** Ticked by the person, never pre-ticked. */
  consent: true;
  /** Which consent text the form showed. */
  consent_version: string;
}

/** Public calls that need no session: the site's pilot request form. */
export function createLeadsApi(client: ApiClient) {
  return {
    requestPilot: (body: PilotRequestIn) =>
      client.post<{ status: "received" }>("/public/pilot-requests", body),
  };
}

export type LeadsApi = ReturnType<typeof createLeadsApi>;
