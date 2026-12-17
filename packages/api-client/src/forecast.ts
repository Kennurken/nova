import type { ApiClient } from "./index.js";

/** How the final grade is counted (DF9, owner's ruling 2026-12-17). Sent by the API. */
export interface GradeScale {
  admission_weight: number;
  exam_weight: number;
  /** Lowest admission rating for the exam, and lowest exam score to pass. */
  pass_mark: number;
  /** Best first; the last one is F from 0. */
  letters: { letter: string; from_score: number }[];
}

export interface ExamNeed {
  letter: string;
  /** Lowest exam points for this letter or better; null: out of reach. */
  exam: number | null;
}

export interface SubjectForecast {
  subject_id: string;
  subject_name: string;
  midterm1: number | null;
  midterm2: number | null;
  /** (midterm1 + midterm2) / 2, one decimal; null until both are graded. */
  admission: number | null;
  admitted: boolean;
  exam: number | null;
  /** Only once the exam is graded. */
  final: number | null;
  letter: string | null;
  /** Empty until the admission is known. */
  needed: ExamNeed[];
}

export interface ForecastOut {
  term_id: string;
  scale: GradeScale;
  subjects: SubjectForecast[];
}

/**
 * The final score for an exam result, for the exam slider. Same arithmetic as the
 * server (`app/grades/final.py`): one decimal, half up. Counted in whole tenths, so
 * 0.6 × 74.9 does not turn into 44.940000000000005 and round the wrong way.
 */
export function finalScore(scale: GradeScale, admission: number, exam: number): number {
  const admissionTenths = Math.round(admission * 10);
  const a = Math.round(scale.admission_weight * 10);
  const e = Math.round(scale.exam_weight * 10);
  return Math.floor((a * admissionTenths + e * exam * 10 + 5) / 10) / 10;
}

/** The letter for an exam result: F without admission or below the exam pass mark. */
export function letterFor(scale: GradeScale, admission: number, exam: number): string {
  const fail = scale.letters[scale.letters.length - 1]?.letter ?? "F";
  if (admission < scale.pass_mark || exam < scale.pass_mark) return fail;
  const score = finalScore(scale, admission, exam);
  return scale.letters.find((l) => score >= l.from_score)?.letter ?? fail;
}

/** Typed calls for the student's own forecast (DF9). Students only; 403 for the rest. */
export function createForecastApi(client: ApiClient) {
  return {
    mine: (termId: string) =>
      client.get<ForecastOut>("/students/me/forecast", { query: { term_id: termId } }),
  };
}

export type ForecastApi = ReturnType<typeof createForecastApi>;
