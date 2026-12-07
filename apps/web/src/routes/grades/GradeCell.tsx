import type { GradeOut } from "@zofu/api-client";
import { ApiError } from "@zofu/api-client";
import { useId, useRef, useState } from "react";
import { gradesApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { controlClass } from "../../ui/Field";
import { HistoryIcon } from "../../ui/icons";

export interface GradeCellProps {
  studentId: string;
  lessonId: string;
  heldOn: string;
  dateLabel: string;
  grade: GradeOut | undefined;
  canEdit: boolean;
  /** University admin: every correction needs a reason, not only one outside their own class. */
  alwaysAskReason: boolean;
  onSaved: (grade: GradeOut) => void;
  onOpenHistory: (gradeId: string) => void;
}

type Mode =
  | { kind: "view" }
  | { kind: "edit"; points: string }
  | { kind: "reason"; points: number; reason: string };

/** One cell of the grades table: shows the points, edits in place, opens the cell's history. */
export function GradeCell({
  studentId,
  lessonId,
  heldOn,
  dateLabel,
  grade,
  canEdit,
  alwaysAskReason,
  onSaved,
  onOpenHistory,
}: GradeCellProps) {
  const { t } = useLocale();
  const inputId = useId();
  const [mode, setMode] = useState<Mode>({ kind: "view" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const skipBlurSave = useRef(false);

  async function save(points: number, reason?: string): Promise<void> {
    setSaving(true);
    setError(null);
    try {
      const saved = await gradesApi.setClassGrade(studentId, lessonId, {
        held_on: heldOn,
        points,
        ...(reason ? { reason } : {}),
      });
      onSaved(saved);
      setMode({ kind: "view" });
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "reason_required") {
        setMode({ kind: "reason", points, reason: "" });
      } else {
        setError(cause instanceof ApiError ? cause.message : t("error.generic"));
      }
    } finally {
      setSaving(false);
    }
  }

  function startEdit() {
    if (!canEdit) return;
    setError(null);
    setMode({ kind: "edit", points: grade ? String(grade.points) : "" });
  }

  function commit(raw: string) {
    const trimmed = raw.trim();
    if (trimmed === "") {
      // Cleared on purpose: cancel, not an error.
      setMode({ kind: "view" });
      return;
    }
    const points = Number(trimmed);
    if (!Number.isInteger(points) || points < 0 || points > 100) {
      setError(t("grades.invalidPoints"));
      return; // stays in edit mode so the value isn't lost
    }
    setError(null);
    if (grade && points === grade.points) {
      setMode({ kind: "view" });
      return;
    }
    if (alwaysAskReason) {
      setMode({ kind: "reason", points, reason: "" });
      return;
    }
    void save(points);
  }

  if (mode.kind === "reason") {
    return (
      <div className="grid gap-4">
        <input
          autoFocus
          type="text"
          aria-label={t("grades.reasonLabel")}
          value={mode.reason}
          onChange={(event) => setMode({ ...mode, reason: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === "Enter") void save(mode.points, mode.reason);
            if (event.key === "Escape") setMode({ kind: "view" });
          }}
          className={controlClass + " h-28 px-8 text-small"}
        />
        <p className="text-small text-sub">{t("grades.reasonRequired")}</p>
        {error ? <p className="text-small text-busy">{error}</p> : null}
        <div className="flex gap-6">
          <button
            type="button"
            disabled={saving || !mode.reason.trim()}
            onClick={() => void save(mode.points, mode.reason)}
            className="rounded-sm bg-signal px-8 py-4 text-small font-medium text-on-signal disabled:bg-muted disabled:text-sub"
          >
            {t("grades.save")}
          </button>
          <button
            type="button"
            onClick={() => setMode({ kind: "view" })}
            className="rounded-sm px-8 py-4 text-small font-medium text-sub hover:bg-paper"
          >
            {t("grades.cancel")}
          </button>
        </div>
      </div>
    );
  }

  if (mode.kind === "edit") {
    const errorId = `${inputId}-error`;
    return (
      <div className="grid gap-2">
        <input
          id={inputId}
          autoFocus
          type="number"
          inputMode="numeric"
          min={0}
          max={100}
          step={1}
          aria-label={t("grades.pointsLabel", { date: dateLabel })}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          defaultValue={mode.points}
          disabled={saving}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit(event.currentTarget.value);
            if (event.key === "Escape") {
              skipBlurSave.current = true;
              setError(null);
              setMode({ kind: "view" });
            }
          }}
          onBlur={(event) => {
            if (skipBlurSave.current) {
              skipBlurSave.current = false;
              return;
            }
            commit(event.currentTarget.value);
          }}
          className={controlClass + " h-28 w-56 px-6 text-right text-small tabular-nums"}
        />
        {error ? (
          <p id={errorId} className="text-small text-busy">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-4">
        {canEdit ? (
          <button
            type="button"
            onClick={startEdit}
            aria-label={t("grades.pointsLabel", { date: dateLabel })}
            className="min-w-24 rounded-sm px-6 py-2 text-right text-small font-medium tabular-nums hover:bg-paper"
          >
            {grade ? grade.points : "—"}
          </button>
        ) : (
          <span className="min-w-24 px-6 py-2 text-right text-small tabular-nums text-sub">
            {grade ? grade.points : "—"}
          </span>
        )}
        {grade ? (
          <button
            type="button"
            onClick={() => onOpenHistory(grade.id)}
            aria-label={t("grades.history.open")}
            title={t("grades.history.open")}
            className="shrink-0 rounded-sm p-2 text-sub hover:bg-paper hover:text-ink"
          >
            <HistoryIcon />
          </button>
        ) : null}
      </div>
      {error ? <p className="text-small text-busy">{error}</p> : null}
    </div>
  );
}
