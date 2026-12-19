import { useEffect, useState } from "react";
import { ratingsApi, structureApi } from "../../lib/authStore";
import { todayIso } from "../../lib/weeks";
import { currentTerm } from "../home/term";

/** What a student looks like in a list: the photo and the worn shop frame (DF7). */
export interface Face {
  photo: string | null;
  frame: string | null;
}

const NO_FACE: Face = { photo: null, frame: null };

/**
 * Photos and frames of the open group (DSN-115). The roster carries none, the group's
 * rating carries them for every row in one answer, so there is no request per student.
 * Decoration only: until it arrives, or when it fails, the list shows initials. Groups
 * already opened stay known, so their students keep their faces in the search over all groups.
 */
export function useFaces(groupId: string | undefined): (studentId: string) => Face {
  const [faces, setFaces] = useState<ReadonlyMap<string, Face>>(new Map());
  useEffect(() => {
    if (!groupId) return;
    let cancelled = false;
    async function load(id: string) {
      const term = currentTerm(await structureApi.listTerms({ on: todayIso() }));
      if (!term || cancelled) return;
      const { entries } = await ratingsApi.group(id, term.id);
      if (cancelled) return;
      setFaces((known) => {
        const next = new Map(known);
        for (const { student_id, photo, frame } of entries) {
          next.set(student_id, { photo, frame: frame ?? null });
        }
        return next;
      });
    }
    load(groupId).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [groupId]);
  return (studentId) => faces.get(studentId) ?? NO_FACE;
}
