import type { PlanShape, PlanShapeKind, RoomOut } from "@nova/api-client";
import { useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { areaM2, isPlace, metres } from "../../lib/plan/geometry";
import type { Alignment } from "./editorState";
import type { Tool } from "./EditorCanvas";

export const KINDS: readonly PlanShapeKind[] = [
  "room",
  "hall",
  "corridor",
  "stairs",
  "elevator",
  "wc",
  "entrance",
  "label",
];

const KEYS: Partial<Record<Tool, string>> = { select: "V", hand: "H", room: "R", hall: "L" };

const panelTitle = "px-12 pt-12 pb-6 text-small font-semibold text-sub";
const quiet =
  "rounded-md transition-[background-color,color,scale] duration-state hover:bg-paper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal active:scale-[0.97]";

/** A small drawing of a kind in the plan's own style: what the shape will look like. */
export function KindGlyph({ kind }: { kind: PlanShapeKind }) {
  return (
    <svg
      viewBox="0 0 24 16"
      width={24}
      height={16}
      aria-hidden="true"
      className="nova-plan shrink-0"
    >
      {kind === "label" ? (
        <text
          x={12}
          y={12}
          textAnchor="middle"
          fontSize={10}
          fontWeight={800}
          className="plan-number"
        >
          Aa
        </text>
      ) : (
        <rect
          x={kind === "hall" ? 1 : 4}
          y={kind === "corridor" || kind === "entrance" ? 5 : 2}
          width={kind === "hall" ? 22 : 16}
          height={kind === "corridor" || kind === "entrance" ? 6 : 12}
          className={cx("plan-shape", isPlace({ kind }) && "plan-place")}
          data-kind={kind}
          strokeWidth={1}
        />
      )}
      {kind === "stairs"
        ? [5, 8, 11].map((y) => (
            <line key={y} x1={6} x2={18} y1={y} y2={y} className="plan-symbol" />
          ))
        : null}
      {kind === "elevator" ? (
        <>
          <line x1={6} y1={4} x2={18} y2={12} className="plan-symbol" />
          <line x1={18} y1={4} x2={6} y2={12} className="plan-symbol" />
        </>
      ) : null}
    </svg>
  );
}

/** Select, hand, and the palette of shapes to add. */
export function ToolPanel({
  tool,
  onTool,
  onAddAtCenter,
}: {
  tool: Tool;
  onTool: (tool: Tool) => void;
  /** Keyboard activation adds the shape at once (WCAG 2.5.7: no drag needed). */
  onAddAtCenter: (kind: PlanShapeKind) => void;
}) {
  const { t } = useLocale();
  const name = (tool: Tool) =>
    tool === "select" || tool === "hand" ? t(`editor.${tool}`) : t(`plan.kind.${tool}`);
  const titled = (tool: Tool) => {
    const key = KEYS[tool];
    return key ? t("editor.shortcut", { name: name(tool), key }) : name(tool);
  };
  const toolIndex = tool === "hand" ? 1 : 0;

  return (
    <div className="grid gap-4 border-b border-line pb-12">
      <h2 className={panelTitle}>{t("editor.tools")}</h2>
      <div
        role="group"
        aria-label={t("editor.tools")}
        className="relative mx-12 grid grid-cols-2 rounded-lg bg-muted p-4"
      >
        <span
          aria-hidden="true"
          className={cx(
            "absolute top-4 bottom-4 left-4 w-[calc(50%-4px)] rounded-md bg-surface shadow-[0_1px_3px_rgb(23_33_43/0.14)] transition-[transform,opacity] duration-enter ease-out motion-reduce:transition-none",
            tool !== "select" && tool !== "hand" && "opacity-0",
          )}
          style={{ transform: `translateX(${toolIndex * 100}%)` }}
        />
        {(["select", "hand"] as const).map((each) => (
          <button
            key={each}
            type="button"
            aria-pressed={tool === each}
            title={titled(each)}
            onClick={() => onTool(each)}
            className={cx(
              "relative z-10 min-h-control rounded-md text-small font-semibold transition-colors duration-state focus-visible:outline-2 focus-visible:outline-signal",
              tool === each ? "text-ink" : "text-sub hover:text-ink",
            )}
          >
            {name(each)}
          </button>
        ))}
      </div>
      <h2 className={panelTitle}>{t("editor.add")}</h2>
      <div
        role="group"
        aria-label={t("editor.add")}
        aria-describedby="nova-editor-add"
        className="grid grid-cols-3 gap-2 px-8"
      >
        {KINDS.map((kind) => {
          const armed = tool === kind;
          return (
            <button
              key={kind}
              type="button"
              aria-pressed={armed}
              title={titled(kind)}
              onClick={(event: MouseEvent<HTMLButtonElement>) => {
                // A keyboard press (detail 0) places the shape; a click arms the tool.
                if (event.detail === 0) onAddAtCenter(kind);
                else onTool(armed ? "select" : kind);
              }}
              className={cx(
                quiet,
                "grid min-h-[3.25rem] place-items-center content-center gap-4 px-4 py-6 text-center text-micro font-medium text-ink",
                armed &&
                  "bg-signal-tint text-signal inset-ring-2 inset-ring-signal hover:bg-signal-tint",
              )}
            >
              <KindGlyph kind={kind} />
              <span className="text-balance">{t(`plan.kind.${kind}`)}</span>
            </button>
          );
        })}
      </div>
      <p id="nova-editor-add" className="px-12 text-micro text-sub">
        {t("editor.addHint")}
      </p>
    </div>
  );
}

/** Every shape of the floor, top of the drawing first; and the building's rooms not yet placed. */
export function LayersPanel({
  shapes,
  selection,
  nameOf,
  onSelect,
  unplaced,
  onPlace,
}: {
  shapes: readonly PlanShape[];
  selection: readonly string[];
  nameOf: (shape: PlanShape) => string;
  onSelect: (ids: string[], add: boolean) => void;
  unplaced: readonly RoomOut[];
  onPlace: (room: RoomOut) => void;
}) {
  const { t } = useLocale();
  const ordered = [...shapes].reverse();
  return (
    <div className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)_auto_auto]">
      <h2 className={panelTitle}>{t("editor.layers")}</h2>
      <ul
        aria-label={t("editor.layers")}
        className="grid content-start gap-2 overflow-y-auto px-8 pb-8"
      >
        {ordered.map((shape) => {
          const picked = selection.includes(shape.id);
          return (
            <li key={shape.id}>
              <button
                type="button"
                aria-pressed={picked}
                onClick={(event) =>
                  onSelect([shape.id], event.shiftKey || event.metaKey || event.ctrlKey)
                }
                className={cx(
                  quiet,
                  "flex min-h-[2rem] w-full items-center gap-8 px-8 text-left text-small",
                  picked
                    ? "bg-signal-tint font-semibold text-signal hover:bg-signal-tint"
                    : "text-ink",
                )}
              >
                <KindGlyph kind={shape.kind} />
                <span className="min-w-0 flex-1 truncate">{nameOf(shape)}</span>
                {isPlace(shape) && !shape.room_id ? (
                  <span className="text-micro text-soon-text">{t("editor.roomNone")}</span>
                ) : null}
              </button>
            </li>
          );
        })}
      </ul>
      <h2 className={cx(panelTitle, "border-t border-line")}>{t("editor.unplaced")}</h2>
      <div className="max-h-[9.5rem] overflow-y-auto px-8 pb-12">
        {unplaced.length === 0 ? (
          <p className="px-4 text-micro text-sub">{t("editor.allPlaced")}</p>
        ) : (
          <>
            <p className="px-4 pb-6 text-micro text-sub">{t("editor.unplacedHint")}</p>
            <ul className="flex flex-wrap gap-4">
              {unplaced.map((room) => (
                <li key={room.id}>
                  <button
                    type="button"
                    onClick={() => onPlace(room)}
                    aria-label={t("room.plate", { number: room.name })}
                    className="min-h-control min-w-control rounded-sm bg-plate px-8 text-small font-extrabold text-on-plate tabular-nums transition-[background-color,scale] duration-state hover:bg-signal focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal active:scale-[0.96]"
                  >
                    {room.name}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

/** A metres field that edits decimetres: commits on Enter or leaving it, Esc puts it back. */
function MetreField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (dm: number) => void;
}) {
  const { locale } = useLocale();
  const shown = metres(value, locale);
  const [text, setText] = useState<string | null>(null);
  function apply() {
    if (text === null) return;
    const parsed = Number(text.replace(",", ".").trim());
    setText(null);
    if (Number.isFinite(parsed)) onCommit(Math.round(parsed * 10));
  }
  return (
    <label className="grid gap-4 text-micro font-medium text-sub">
      {label}
      <input
        inputMode="decimal"
        value={text ?? shown}
        onChange={(event) => setText(event.target.value)}
        onBlur={apply}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key === "Enter") apply();
          if (event.key === "Escape") setText(null);
        }}
        className="h-control w-full min-w-0 rounded-md border border-field bg-surface px-8 text-body text-ink tabular-nums transition-[border-color] focus-visible:border-signal focus-visible:outline-2 focus-visible:outline-signal"
      />
    </label>
  );
}

/** Free text committed once, on Enter or leaving the field: one history step, not one per letter. */
function TextCommitField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  function apply() {
    if (text === null) return;
    const next = text.trim();
    setText(null);
    if (next !== value) onCommit(next);
  }
  return (
    <label className="grid gap-4 text-micro font-medium text-sub">
      {label}
      <input
        value={text ?? value}
        maxLength={80}
        onChange={(event) => setText(event.target.value)}
        onBlur={apply}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          if (event.key === "Enter") apply();
          if (event.key === "Escape") setText(null);
        }}
        className="h-control w-full min-w-0 rounded-md border border-field bg-surface px-8 text-body text-ink focus-visible:border-signal focus-visible:outline-2 focus-visible:outline-signal"
      />
    </label>
  );
}

function SmallButton({
  onClick,
  children,
  danger,
  disabled,
}: {
  onClick: () => void;
  children: ReactNode;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cx(
        quiet,
        "min-h-control px-10 text-small font-semibold inset-ring inset-ring-line disabled:cursor-not-allowed disabled:opacity-50",
        danger ? "text-busy" : "text-ink",
      )}
    >
      {children}
    </button>
  );
}

export interface RoomChoice {
  room: RoomOut;
  /** Placed on another floor: cannot be linked here. */
  elsewhere: number | null;
}

/** Properties of the selection: one shape in full, several with align and delete. */
export function Inspector({
  picked,
  rooms,
  onPatch,
  onLink,
  onCreateRoom,
  newRoomName,
  onNewRoomNameChange,
  createRoomBusy,
  createRoomError,
  onDeleteRoom,
  onReorder,
  onDuplicate,
  onRemove,
  onAlign,
  canRaise,
  canLower,
}: {
  picked: readonly PlanShape[];
  rooms: readonly RoomChoice[];
  onPatch: (patch: Partial<PlanShape>) => void;
  onLink: (roomId: string | null) => void;
  /** Types a room number that isn't in the directory yet: create it and link it here. */
  onCreateRoom: (name: string) => void;
  newRoomName: string;
  onNewRoomNameChange: (name: string) => void;
  createRoomBusy: boolean;
  createRoomError: string | null;
  /** Removes the room itself, not just this shape's link to it (confirmed first). */
  onDeleteRoom: (roomId: string) => void;
  onReorder: (direction: 1 | -1) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onAlign: (to: Alignment) => void;
  canRaise: boolean;
  canLower: boolean;
}) {
  const { t, locale } = useLocale();
  const single = picked.length === 1 ? picked[0] : null;

  if (picked.length === 0) {
    return <p className="px-12 py-8 text-small text-sub">{t("editor.nothing")}</p>;
  }

  if (!single) {
    const aligns: [Alignment, string][] = [
      ["left", t("editor.alignLeft")],
      ["center", t("editor.alignCenter")],
      ["right", t("editor.alignRight")],
      ["top", t("editor.alignTop")],
      ["middle", t("editor.alignMiddle")],
      ["bottom", t("editor.alignBottom")],
    ];
    return (
      <div className="grid gap-12 px-12 pb-12">
        <p className="text-body font-semibold">{t("editor.selected", { count: picked.length })}</p>
        <div role="group" aria-label={t("editor.align")} className="grid grid-cols-2 gap-4">
          {aligns.map(([to, label]) => (
            <SmallButton key={to} onClick={() => onAlign(to)}>
              {label}
            </SmallButton>
          ))}
        </div>
        <div className="flex flex-wrap gap-4">
          <SmallButton onClick={onDuplicate}>{t("editor.duplicate")}</SmallButton>
          <SmallButton onClick={onRemove} danger>
            {t("editor.remove")}
          </SmallButton>
        </div>
      </div>
    );
  }

  const roomId = single.room_id;

  return (
    <div key={single.id} className="nova-inspector grid gap-12 px-12 pb-12">
      <label className="grid gap-4 text-micro font-medium text-sub">
        {t("editor.kind")}
        <select
          value={single.kind}
          onChange={(event) => onPatch({ kind: event.target.value as PlanShapeKind })}
          className="h-control w-full rounded-md border border-field bg-surface px-8 text-body text-ink focus-visible:outline-2 focus-visible:outline-signal"
        >
          {KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(`plan.kind.${kind}`)}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-8">
        <MetreField label={t("editor.x")} value={single.x} onCommit={(x) => onPatch({ x })} />
        <MetreField label={t("editor.y")} value={single.y} onCommit={(y) => onPatch({ y })} />
        <MetreField label={t("editor.w")} value={single.w} onCommit={(w) => onPatch({ w })} />
        <MetreField label={t("editor.h")} value={single.h} onCommit={(h) => onPatch({ h })} />
      </div>
      <p className="text-small text-sub tabular-nums">
        {t("editor.area", {
          area: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(areaM2(single)),
        })}
      </p>
      {isPlace(single) ? (
        <label className="grid gap-4 text-micro font-medium text-sub">
          {t("editor.room")}
          <select
            value={single.room_id ?? ""}
            onChange={(event) => onLink(event.target.value || null)}
            className="h-control w-full rounded-md border border-field bg-surface px-8 text-body text-ink focus-visible:outline-2 focus-visible:outline-signal"
          >
            <option value="">{t("editor.roomNone")}</option>
            {rooms.map(({ room, elsewhere }) => (
              <option key={room.id} value={room.id} disabled={elsewhere !== null}>
                {elsewhere !== null
                  ? `${room.name}, ${t("room.floor", { floor: elsewhere })}`
                  : room.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {isPlace(single) ? (
        <div className="grid gap-4">
          <div className="grid grid-cols-[1fr_auto] gap-4">
            <input
              type="text"
              value={newRoomName}
              onChange={(event) => onNewRoomNameChange(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                onCreateRoom(newRoomName);
              }}
              placeholder={t("editor.newRoomPlaceholder")}
              aria-label={t("editor.newRoomPlaceholder")}
              className="h-control w-full rounded-md border border-field bg-surface px-8 text-body text-ink focus-visible:outline-2 focus-visible:outline-signal"
            />
            <SmallButton
              onClick={() => onCreateRoom(newRoomName)}
              disabled={!newRoomName.trim() || createRoomBusy}
            >
              {t("editor.newRoomCreate")}
            </SmallButton>
          </div>
          {createRoomError ? <p className="text-micro text-busy">{createRoomError}</p> : null}
        </div>
      ) : null}
      {isPlace(single) && roomId ? (
        <SmallButton onClick={() => onDeleteRoom(roomId)} danger>
          {t("editor.deleteRoom")}
        </SmallButton>
      ) : null}
      <TextCommitField
        label={t("editor.label")}
        value={single.label ?? ""}
        onCommit={(label) => onPatch({ label: label || null })}
      />
      <div className="flex flex-wrap gap-4">
        <SmallButton onClick={() => onReorder(1)} disabled={!canRaise}>
          {t("editor.raise")}
        </SmallButton>
        <SmallButton onClick={() => onReorder(-1)} disabled={!canLower}>
          {t("editor.lower")}
        </SmallButton>
        <SmallButton onClick={onDuplicate}>{t("editor.duplicate")}</SmallButton>
        <SmallButton onClick={onRemove} danger>
          {t("editor.remove")}
        </SmallButton>
      </div>
    </div>
  );
}
