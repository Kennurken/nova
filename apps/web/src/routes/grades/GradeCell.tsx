import type { GradeOut, MilestoneKind } from "@nova/api-client";
import { ApiError } from "@nova/api-client";
import { memo, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cx } from "../../lib/cx";
import { gradesApi } from "../../lib/authStore";
import { useLocale } from "../../lib/i18n";
import { controlClass } from "../../ui/Field";
import { focusCell, type Direction } from "./grid";

/** Below this many points a grade reads as low (FE5, ruling in DECISIONS.md). */
export const LOW_POINTS = 50;

const FLASH_MS = 400;

export interface GradeCellProps {
  studentId: string;
  /** The class this cell grades; unused for a milestone cell. */
  lessonId?: string;
  heldOn?: string;
  /** A РК1 / РК2 / exam cell instead of a class: saved per subject and term. */
  milestone?: { subjectId: string; termId: string; kind: MilestoneKind };
  dateLabel: string;
  grade: GradeOut | undefined;
  canEdit: boolean;
  /** University admin: every correction needs a reason, not only one outside their own class. */
  alwaysAskReason: boolean;
  /** Narrow lecture column: an empty cell stays blank instead of showing a dash. */
  quiet?: boolean;
  /** `row:column` in the journal grid, for arrow-key moves. */
  position?: string;
  onSaved: (grade: GradeOut) => void;
  /** Focus is on this cell when it's called: the journal returns it there on close. */
  onOpenHistory: (gradeId: string) => void;
}

type Mode =
  | { kind: "view" }
  | { kind: "edit"; points: string; typed?: boolean }
  | { kind: "reason"; points: number; reason: string };

const ARROWS: Record<string, Direction> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

/** One cell of the grades table: shows the points, edits in place, opens the cell's history. */
export const GradeCell = memo(function GradeCell({
  studentId,
  lessonId = "",
  heldOn = "",
  milestone,
  dateLabel,
  grade,
  canEdit,
  alwaysAskReason,
  quiet = false,
  position,
  onSaved,
  onOpenHistory,
}: GradeCellProps) {
  const { t } = useLocale();
  const inputId = useId();
  const describedId = useId();
  const [mode, setMode] = useState<Mode>({ kind: "view" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState(0);
  const skipBlurSave = useRef(false);
  const busy = useRef(false);
  // After Enter, Escape or an arrow the keyboard stays in the grid: focus goes back to
  // this cell (or moves on). After a blur save it stays wherever the person clicked.
  const after = useRef<"none" | "self" | Direction>("none");
  const cellRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (mode.kind !== "view") return;
    const target = after.current;
    after.current = "none";
    const cell = cellRef.current;
    if (!cell || target === "none") return;
    if (target === "self") cell.focus();
    else if (!focusCell(cell, target)) cell.focus();
  }, [mode]);

  useEffect(() => {
    const cell = cellRef.current;
    if (!flash || !cell || typeof cell.animate !== "function") return;
    // Colour only, no movement: kept under reduced motion too.
    cell.animate(
      [
        { backgroundColor: "var(--color-signal-tint)" },
        { backgroundColor: "var(--color-signal-tint)", offset: 0.4 },
        { backgroundColor: "transparent" },
      ],
      { duration: FLASH_MS, easing: "ease-out" },
    );
  }, [flash]);

  // A failed save re-enables the input: put the caret back so the value can be fixed.
  useEffect(() => {
    if (error && mode.kind === "edit" && !saving) inputRef.current?.focus();
  }, [error, mode.kind, saving]);

  async function save(points: number, reason?: string): Promise<void> {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      const saved = milestone
        ? await gradesApi.setMilestoneGrade(studentId, milestone.subjectId, milestone.kind, {
            term_id: milestone.termId,
            points,
            ...(reason ? { reason } : {}),
          })
        : await gradesApi.setClassGrade(studentId, lessonId, {
            held_on: heldOn,
            points,
            ...(reason ? { reason } : {}),
          });
      onSaved(saved);
      setFlash((count) => count + 1);
      setMode({ kind: "view" });
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "reason_required") {
        setMode({ kind: "reason", points, reason: "" });
      } else {
        after.current = "none";
        setError(cause instanceof ApiError ? cause.message : t("error.generic"));
      }
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  function startEdit(initial?: string) {
    if (!canEdit) return;
    setError(null);
    setMode(
      initial === undefined
        ? { kind: "edit", points: grade ? String(grade.points) : "" }
        : { kind: "edit", points: initial, typed: true },
    );
  }

  function leave(next: "none" | "self" | Direction) {
    after.current = next;
    setMode({ kind: "view" });
  }

  function commit(raw: string, next: "none" | "self" | Direction) {
    if (busy.current) return;
    const trimmed = raw.trim();
    if (trimmed === "") {
      // Cleared on purpose: cancel, not an error.
      setError(null);
      leave(next);
      return;
    }
    const points = Number(trimmed);
    if (!Number.isInteger(points) || points < 0 || points > 100) {
      setError(t("grades.invalidPoints"));
      return; // stays in edit mode so the value isn't lost
    }
    setError(null);
    if (grade && points === grade.points) {
      leave(next);
      return;
    }
    if (alwaysAskReason) {
      setMode({ kind: "reason", points, reason: "" });
      return;
    }
    after.current = next;
    void save(points);
  }

  function onViewKey(event: KeyboardEvent<HTMLElement>) {
    const direction = ARROWS[event.key];
    if (direction) {
      event.preventDefault();
      focusCell(event.currentTarget, direction);
      return;
    }
    // Typing a digit on a focused cell starts entry with that digit, as in a spreadsheet.
    if (canEdit && /^\d$/.test(event.key) && !event.altKey && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      startEdit(event.key);
    }
  }

  if (mode.kind === "reason") {
    return (
      <div className="grid gap-4 p-4">
        <input
          autoFocus
          type="text"
          aria-label={t("grades.reasonLabel")}
          value={mode.reason}
          onChange={(event) => setMode({ ...mode, reason: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              after.current = "self";
              void save(mode.points, mode.reason);
            }
            if (event.key === "Escape") leave("self");
          }}
          className={controlClass + " h-28 min-w-[160px] px-8 text-small"}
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
            onClick={() => leave("self")}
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
      <div className="grid gap-4 p-4">
        <input
          ref={inputRef}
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
          // A digit typed on the cell is the start of the value: keep it, don't select it.
          onFocus={(event) => {
            if (!mode.typed) {
              event.target.select();
              return;
            }
            // Re-setting the value puts the caret after it (number inputs have no
            // setSelectionRange), so the next digit lands second, not first.
            const typed = event.target.value;
            event.target.value = "";
            event.target.value = typed;
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit(event.currentTarget.value, "self");
              return;
            }
            if (event.key === "Escape") {
              skipBlurSave.current = true;
              setError(null);
              leave("self");
              return;
            }
            // Up and down move along the column (the number input would step the value).
            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              event.preventDefault();
              skipBlurSave.current = true;
              commit(event.currentTarget.value, event.key === "ArrowUp" ? "up" : "down");
            }
          }}
          onBlur={(event) => {
            if (skipBlurSave.current) {
              skipBlurSave.current = false;
              return;
            }
            commit(event.currentTarget.value, "none");
          }}
          className={
            controlClass +
            " h-28 w-full min-w-[48px] px-6 text-right text-small tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
          }
        />
        {error ? (
          <p id={errorId} role="alert" className="max-w-[160px] text-small text-busy">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  const low = grade !== undefined && grade.points < LOW_POINTS;
  const value = grade ? String(grade.points) : quiet ? "" : "—";
  // The name carries the visible value (WCAG 2.5.3, so voice control finds "44");
  // the description adds what colour alone would say.
  const pointsName = t("grades.pointsLabel", { date: dateLabel });
  const name = grade ? `${pointsName}: ${grade.points}` : pointsName;
  const details = grade
    ? [low ? t("grades.lowScore") : null, t("grades.hasHistory")].filter(Boolean).join(", ")
    : t("grades.noGrade");
  const valueClass = cx(
    "block w-full rounded-sm px-10 py-6 text-right text-small tabular-nums",
    low ? "font-semibold text-busy" : grade ? "font-medium text-ink" : "text-sub",
  );
  const corner = grade ? (
    <span
      aria-hidden
      className="pointer-events-none absolute top-0 right-0 size-6 bg-sub/60 [clip-path:polygon(0_0,100%_0,100%_100%)]"
    />
  ) : null;

  if (canEdit) {
    return (
      <div className="relative">
        <button
          ref={cellRef}
          type="button"
          data-cell={position}
          onClick={() => startEdit()}
          onKeyDown={onViewKey}
          aria-label={name}
          aria-describedby={describedId}
          className={cx(
            valueClass,
            "min-h-[32px] outline-offset-[-2px] hover:bg-paper focus-visible:outline-2 focus-visible:outline-signal",
          )}
        >
          {value}
        </button>
        <span id={describedId} hidden>
          {details}
        </span>
        {grade ? (
          <button
            type="button"
            onClick={() => {
              cellRef.current?.focus();
              onOpenHistory(grade.id);
            }}
            aria-label={t("grades.history.open")}
            aria-describedby={describedId}
            title={t("grades.history.open")}
            // 24 x 24 target (WCAG 2.5.8) over the corner; the mark itself stays small.
            className="group absolute top-0 right-0 size-24 focus-visible:outline-2 focus-visible:outline-signal"
          >
            <span className="absolute top-0 right-0 size-6 bg-sub/60 [clip-path:polygon(0_0,100%_0,100%_100%)] group-hover:size-8 group-hover:bg-signal" />
          </button>
        ) : null}
      </div>
    );
  }

  if (grade) {
    // Read-only: the whole cell opens the history.
    return (
      <div className="relative">
        <button
          ref={cellRef}
          type="button"
          data-cell={position}
          onClick={(event) => {
            event.currentTarget.focus();
            onOpenHistory(grade.id);
          }}
          onKeyDown={onViewKey}
          aria-label={`${dateLabel}: ${grade.points}`}
          aria-describedby={describedId}
          className={cx(
            valueClass,
            "min-h-[32px] outline-offset-[-2px] hover:bg-paper focus-visible:outline-2 focus-visible:outline-signal",
          )}
        >
          {value}
        </button>
        <span id={describedId} hidden>
          {`${details}. ${t("grades.history.open")}`}
        </span>
        {corner}
      </div>
    );
  }

  return <span className={cx(valueClass, "min-h-[32px]")}>{value}</span>;
});
