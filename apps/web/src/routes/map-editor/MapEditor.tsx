import type {
  BuildingOut,
  FloorPlanOut,
  PlanShape,
  PlanShapeKind,
  RoomOut,
} from "@nova/api-client";
import { ApiError } from "@nova/api-client";
import type { MessageKey } from "@nova/i18n";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { structureApi } from "../../lib/authStore";
import { cx } from "../../lib/cx";
import { useLocale, useT } from "../../lib/i18n";
import { animate } from "../../lib/motion";
import { autoLayout } from "../../lib/plan/geometry";
import { floorOf } from "../../lib/roomStatus";
import { buttonClass } from "../../ui/Button";
import { CheckIcon, SpinnerIcon } from "../../ui/icons";
import { PageHeader } from "../../ui/PageHeader";
import { EditorSkeleton } from "../../ui/PageSkeletons";
import { EmptyState, ErrorState } from "../../ui/States";
import { toast } from "../../ui/Toast";
import { FloorSwitcher } from "../map/FloorSwitcher";
import type { PlaceInfo } from "../map/PlanShapes";
import { EditorCanvas, type EditorCanvasHandle, type Tool } from "./EditorCanvas";
import {
  addShape,
  align,
  changesSince,
  commit,
  createDoc,
  duplicate,
  linkRoom,
  makeShape,
  moveBy,
  patchShapes,
  redo,
  removeShapes,
  reorder,
  resizeBy,
  select,
  sheetFor,
  undo,
  type EditorDoc,
} from "./editorState";
import { Inspector, LayersPanel, ToolPanel, type RoomChoice } from "./Panels";

interface Draft {
  doc: EditorDoc;
  /** Shapes as last stored, for the change summary. */
  saved: PlanShape[];
  revision: number;
  /** Laid out from room numbers; becomes a plan on the first save. */
  auto: boolean;
}

type SaveState = "idle" | "saving" | "saved" | "conflict" | "invalid" | "error";

// Server codes for `plan_problem` (services/api/app/structure/floor_plans.py), each with its
// own message; an unlisted or missing code (another validation case) falls back to `editor.invalid`.
const INVALID_MESSAGE_KEYS: Record<string, MessageKey> = {
  shape_outside_plan: "editor.invalidShapeOutsidePlan",
  shape_wrong_room: "editor.invalidShapeWrongRoom",
  room_duplicated_here: "editor.invalidRoomDuplicatedHere",
  room_placed_on_another_floor: "editor.invalidRoomPlacedOnAnotherFloor",
  duplicate_shape_id: "editor.invalidDuplicateShapeId",
};

const WIDE = "(min-width: 1024px)";
const subscribeWide = (onChange: () => void) => {
  const query = typeof window.matchMedia === "function" ? window.matchMedia(WIDE) : null;
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
};
const isWide = () =>
  typeof window.matchMedia === "function" ? window.matchMedia(WIDE).matches : true;

const TOOL_KEYS: Record<string, Tool> = { v: "select", h: "hand", r: "room", l: "hall" };

function typing(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

/**
 * The map editor (U5), for the university admin: a floor plan edited like a design file.
 * Layers and the palette on the left, the canvas in the middle, properties on the right.
 * Each floor keeps its own draft while you switch floors; a save stores one floor whole,
 * with the revision it started from so nobody's work is overwritten silently.
 */
export function MapEditor() {
  const { t, locale } = useLocale();
  const wide = useSyncExternalStore(subscribeWide, isWide, () => true);
  const canvas = useRef<EditorCanvasHandle>(null);
  const [buildings, setBuildings] = useState<BuildingOut[] | null>(null);
  const [rooms, setRooms] = useState<RoomOut[]>([]);
  const [plans, setPlans] = useState<FloorPlanOut[]>([]);
  const [failed, setFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [buildingId, setBuildingId] = useState<string | null>(null);
  const [floor, setFloor] = useState(1);
  const [extraFloors, setExtraFloors] = useState<Record<string, number[]>>({});
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [tool, setTool] = useState<Tool>("select");
  const [save, setSave] = useState<SaveState>("idle");
  const [invalidCode, setInvalidCode] = useState<string | undefined>(undefined);
  const born = useRef<string | null>(null);
  const [addingBuilding, setAddingBuilding] = useState(false);
  const [newBuildingName, setNewBuildingName] = useState("");
  const [addBuildingBusy, setAddBuildingBusy] = useState(false);
  const [addBuildingError, setAddBuildingError] = useState<string | null>(null);
  const [renamingBuilding, setRenamingBuilding] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [linkingBuilding, setLinkingBuilding] = useState(false);
  const [linkValue, setLinkValue] = useState("");
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [newRoomName, setNewRoomName] = useState("");
  const [createRoomBusy, setCreateRoomBusy] = useState(false);
  const [createRoomError, setCreateRoomError] = useState<string | null>(null);
  const [pickedShapeId, setPickedShapeId] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [list, allRooms] = await Promise.all([
          structureApi.listBuildings(),
          structureApi.listRooms(),
        ]);
        // A building with no drawn plan yet (B6 isn't built on every server): a failed
        // fetch here reads the same as an empty list, not a reason to fail the editor.
        const stored = (
          await Promise.all(
            list.map((b) => structureApi.listFloorPlans(b.id).catch(() => [] as FloorPlanOut[])),
          )
        ).flat();
        if (cancelled) return;
        setBuildings(list);
        setRooms(allRooms);
        setPlans(stored);
        setFailed(false);
      } catch {
        if (!cancelled) setFailed(true);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [reloadTick, locale]);

  const building = buildingId ?? buildings?.[0]?.id ?? null;
  const key = `${building ?? ""}:${floor}`;
  const buildingRooms = rooms.filter((r) => r.building_id === building);
  const floors = [
    ...new Set([
      ...plans.filter((p) => p.building_id === building).map((p) => p.floor),
      ...buildingRooms.map((r) => floorOf(r.name)),
      ...(extraFloors[building ?? ""] ?? []),
    ]),
  ].sort((a, b) => a - b);

  function startDraft(forBuilding: string, forFloor: number): Draft {
    const stored = plans.find((p) => p.building_id === forBuilding && p.floor === forFloor);
    if (stored) {
      return {
        doc: createDoc(stored.shapes),
        saved: stored.shapes,
        revision: stored.revision,
        auto: false,
      };
    }
    const placedElsewhere = new Set(
      plans
        .filter((p) => p.building_id === forBuilding)
        .flatMap((p) => p.shapes.map((s) => s.room_id)),
    );
    const here = rooms.filter(
      (r) =>
        r.building_id === forBuilding && floorOf(r.name) === forFloor && !placedElsewhere.has(r.id),
    );
    const shapes = here.length > 0 ? autoLayout(here).shapes : [];
    return { doc: createDoc(shapes), saved: [], revision: 0, auto: shapes.length > 0 };
  }

  // The open floor always has a draft; it is stored on its first edit.
  const draft = drafts[key] ?? (building && buildings ? startDraft(building, floor) : null);

  const doc = draft?.doc ?? createDoc([]);
  const change = draft
    ? changesSince(draft.saved, doc.shapes)
    : { added: 0, changed: 0, removed: 0 };
  const dirty = Object.values(drafts).some(
    (d) => JSON.stringify(d.saved) !== JSON.stringify(d.doc.shapes),
  );
  const thisDirty = Boolean(
    draft && (draft.auto || change.added + change.changed + change.removed > 0),
  );

  // Leaving the page with unsaved work asks first.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  function update(change: (doc: EditorDoc) => EditorDoc) {
    setDrafts((all) => {
      const current = all[key] ?? draft;
      if (!current) return all;
      const next = change(current.doc);
      return next === current.doc ? all : { ...all, [key]: { ...current, doc: next } };
    });
    if (save !== "saving") setSave("idle");
  }

  // A just-added shape grows into place once it is on the canvas.
  useEffect(() => {
    const id = born.current;
    if (!id) return;
    born.current = null;
    const node = document.querySelector(`[data-editor] [data-shape="${id}"]`);
    if (node) {
      node.classList.add("nova-born");
      node.addEventListener("animationend", () => node.classList.remove("nova-born"), {
        once: true,
      });
    }
  });

  function create(shape: PlanShape) {
    born.current = shape.id;
    update((d) => addShape(d, shape));
    setTool("select");
  }

  function addAtCenter(kind: PlanShapeKind) {
    const at = canvas.current?.center() ?? { x: 100, y: 100 };
    create(makeShape(kind, at, kind === "label" ? t("plan.kind.label") : null));
  }

  function placeRoom(room: RoomOut) {
    const at = canvas.current?.center() ?? { x: 100, y: 100 };
    const shape = { ...makeShape("room", at), room_id: room.id };
    born.current = shape.id;
    update((d) => addShape(d, shape));
  }

  const picked = doc.shapes.filter((s) => doc.selection.includes(s.id));
  const ids = doc.selection;

  // A typed-but-not-created room number belongs to the shape it was typed for, not the next one.
  if (ids[0] !== pickedShapeId) {
    setPickedShapeId(ids[0]);
    setNewRoomName("");
    setCreateRoomError(null);
  }

  // Rooms placed on other floors of this building (drafts first, then stored plans).
  const elsewhere = new Map<string, number>();
  for (const f of floors) {
    if (f === floor) continue;
    const other = drafts[`${building ?? ""}:${f}`];
    const shapes =
      other?.doc.shapes ??
      plans.find((p) => p.building_id === building && p.floor === f)?.shapes ??
      [];
    for (const s of shapes) if (s.room_id) elsewhere.set(s.room_id, f);
  }
  const here = new Set(doc.shapes.map((s) => s.room_id).filter(Boolean));
  const unplaced = buildingRooms
    .filter((r) => !here.has(r.id) && !elsewhere.has(r.id))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const choices: RoomChoice[] = [...buildingRooms]
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    .map((room) => ({ room, elsewhere: elsewhere.get(room.id) ?? null }));
  const roomName = (id: string) => rooms.find((r) => r.id === id)?.name ?? null;
  const nameOf = (shape: PlanShape) =>
    (shape.room_id && roomName(shape.room_id)) || shape.label || t(`plan.kind.${shape.kind}`);
  const place = (shape: PlanShape): PlaceInfo => ({
    number: shape.room_id ? roomName(shape.room_id) : null,
    now: null,
  });

  // Keys of a design tool, while focus is not in a field.
  useEffect(() => {
    if (!wide) return;
    const onKey = (event: KeyboardEvent) => {
      if (typing(event.target)) return;
      const mod = event.metaKey || event.ctrlKey;
      const k = event.key.toLowerCase();
      const step = event.shiftKey ? 25 : 5;
      const arrows: Record<string, [number, number]> = {
        arrowleft: [-step, 0],
        arrowright: [step, 0],
        arrowup: [0, -step],
        arrowdown: [0, step],
      };
      let handled = true;
      if (mod && k === "z") update(event.shiftKey ? redo : undo);
      else if (mod && k === "y") update(redo);
      else if (mod && k === "d") update((d) => duplicate(d, d.selection));
      else if (mod && k === "a")
        update((d) =>
          select(
            d,
            d.shapes.map((s) => s.id),
          ),
        );
      else if (mod && k === "s") void saveFloor();
      else if (arrows[k] && ids.length > 0) {
        const [dx, dy] = arrows[k] ?? [0, 0];
        update((d) => (mod ? resizeBy(d, d.selection, dx, dy) : moveBy(d, d.selection, dx, dy)));
      } else if ((k === "delete" || k === "backspace") && ids.length > 0) {
        update((d) => removeShapes(d, d.selection));
      } else if (k === "escape") {
        if (tool !== "select") setTool("select");
        else update((d) => select(d, []));
      } else if (!mod && !event.altKey && TOOL_KEYS[k]) setTool(TOOL_KEYS[k] ?? "select");
      else if (!mod && (k === "+" || k === "=")) canvas.current?.zoomBy(1.4);
      else if (!mod && k === "-") canvas.current?.zoomBy(1 / 1.4);
      else if (!mod && k === "0") canvas.current?.fit();
      else handled = false;
      if (handled) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  async function saveFloor() {
    if (!draft || !building || save === "saving") return;
    const shapes = doc.shapes;
    setSave("saving");
    try {
      const stored = await structureApi.putFloorPlan(building, floor, {
        ...sheetFor(shapes),
        shapes,
        revision: draft.revision,
      });
      setPlans((all) => [
        ...all.filter((p) => !(p.building_id === building && p.floor === floor)),
        stored,
      ]);
      setDrafts((all) => {
        const current = all[key];
        if (!current) return all;
        return {
          ...all,
          [key]: { ...current, saved: stored.shapes, revision: stored.revision, auto: false },
        };
      });
      setSave("saved");
      toast(t("toast.planSaved", { floor }), { key: "plan-saved" });
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0;
      setInvalidCode(error instanceof ApiError ? error.code : undefined);
      setSave(status === 409 ? "conflict" : status === 422 ? "invalid" : "error");
    }
  }

  async function reloadFloor() {
    if (!building) return;
    const stored = await structureApi.listFloorPlans(building);
    setPlans((all) => [...all.filter((p) => p.building_id !== building), ...stored]);
    const fresh = stored.find((p) => p.floor === floor);
    if (fresh) {
      setDrafts((all) => ({
        ...all,
        [key]: {
          doc: createDoc(fresh.shapes),
          saved: fresh.shapes,
          revision: fresh.revision,
          auto: false,
        },
      }));
    }
    setSave("idle");
  }

  async function addBuilding() {
    const name = newBuildingName.trim();
    if (!name || addBuildingBusy) return;
    setAddBuildingBusy(true);
    setAddBuildingError(null);
    try {
      const created = await structureApi.createBuilding({ name });
      setBuildings((all) => [...(all ?? []), created].sort((a, b) => a.name.localeCompare(b.name)));
      setBuildingId(created.id);
      setFloor(1);
      setAddingBuilding(false);
      setNewBuildingName("");
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0;
      setAddBuildingError(status === 409 ? t("editor.addBuildingTaken") : t("error.generic"));
    } finally {
      setAddBuildingBusy(false);
    }
  }

  async function renameCurrentBuilding() {
    const name = renameValue.trim();
    if (!building || !name || renameBusy) return;
    setRenameBusy(true);
    setRenameError(null);
    try {
      const updated = await structureApi.renameBuilding(building, name);
      setBuildings((all) =>
        (all ?? [])
          .map((b) => (b.id === updated.id ? updated : b))
          .sort((a, b) => a.name.localeCompare(b.name)),
      );
      setRenamingBuilding(false);
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0;
      setRenameError(status === 409 ? t("editor.addBuildingTaken") : t("error.generic"));
    } finally {
      setRenameBusy(false);
    }
  }

  /** Sets or (empty field) removes the building's link to its point on 2GIS or another map. */
  async function saveBuildingLink() {
    const link = linkValue.trim();
    if (!building || linkBusy) return;
    if (link && !/^https:\/\/\S+$/.test(link)) {
      setLinkError(t("editor.mapLinkInvalid"));
      return;
    }
    setLinkBusy(true);
    setLinkError(null);
    try {
      const updated = await structureApi.setBuildingMapsUrl(building, link || null);
      setBuildings((all) => (all ?? []).map((b) => (b.id === updated.id ? updated : b)));
      setLinkingBuilding(false);
      toast(t(link ? "editor.mapLinkSaved" : "editor.mapLinkRemoved"), { key: "building-link" });
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0;
      setLinkError(status === 422 ? t("editor.mapLinkInvalid") : t("error.generic"));
    } finally {
      setLinkBusy(false);
    }
  }

  async function deleteCurrentBuilding() {
    if (!building || deleteBusy) return;
    if (!window.confirm(t("editor.deleteBuildingConfirm"))) return;
    setDeleteBusy(true);
    try {
      await structureApi.deleteBuilding(building);
      const removedId = building;
      setBuildings((all) => (all ?? []).filter((b) => b.id !== removedId));
      setBuildingId(null);
      setFloor(1);
      setDrafts((all) =>
        Object.fromEntries(Object.entries(all).filter(([k]) => !k.startsWith(`${removedId}:`))),
      );
      setPlans((all) => all.filter((p) => p.building_id !== removedId));
      setExtraFloors((all) =>
        Object.fromEntries(Object.entries(all).filter(([id]) => id !== removedId)),
      );
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0;
      toast(status === 409 ? t("editor.deleteBuildingHasRooms") : t("error.generic"), {
        key: "building-delete-error",
      });
    } finally {
      setDeleteBusy(false);
    }
  }

  async function createRoomAndLink(name: string) {
    const trimmed = name.trim();
    const shapeId = ids[0];
    if (!trimmed || !building || !shapeId || createRoomBusy) return;
    setCreateRoomBusy(true);
    setCreateRoomError(null);
    try {
      const created = await structureApi.createRoom({ building_id: building, name: trimmed });
      setRooms((all) => [...all, created]);
      update((d) => linkRoom(d, shapeId, created.id));
      setNewRoomName("");
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0;
      setCreateRoomError(status === 409 ? t("editor.newRoomTaken") : t("error.generic"));
    } finally {
      setCreateRoomBusy(false);
    }
  }

  async function deleteRoomAndUnlink(roomId: string) {
    const room = rooms.find((r) => r.id === roomId);
    if (!room) return;
    if (!window.confirm(t("editor.deleteRoomConfirm", { name: room.name }))) return;
    try {
      await structureApi.deleteRoom(roomId);
      setRooms((all) => all.filter((r) => r.id !== roomId));
      update((d) => {
        const shape = d.shapes.find((s) => s.room_id === roomId);
        return shape ? linkRoom(d, shape.id, null) : d;
      });
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 0;
      toast(status === 409 ? t("editor.deleteRoomHasBookings") : t("error.generic"), {
        key: "room-delete-error",
      });
    }
  }

  function leaveGuard(event: React.MouseEvent) {
    if (dirty && !window.confirm(t("editor.leave"))) event.preventDefault();
  }

  // The saved tick fades back to the plain button after a moment.
  useEffect(() => {
    if (save !== "saved") return;
    const id = setTimeout(() => setSave("idle"), 1800);
    return () => clearTimeout(id);
  }, [save]);

  // Status line under the toolbar slides in when it changes.
  const statusRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (statusRef.current && ["conflict", "invalid", "error"].includes(save)) {
      animate(statusRef.current, [
        { opacity: 0, transform: "translateY(-4px)" },
        { opacity: 1, transform: "none" },
      ]);
    }
  }, [save]);

  const header = (
    <PageHeader
      title={t("editor.title")}
      actions={
        <Link to="/map" onClick={leaveGuard} className={buttonClass("secondary")}>
          {t("editor.back")}
        </Link>
      }
    />
  );

  if (!wide) {
    return (
      <>
        {header}
        <p className="max-w-measure text-body text-sub">{t("editor.narrow")}</p>
      </>
    );
  }
  if (failed) {
    return (
      <>
        {header}
        <ErrorState
          onRetry={() => {
            // Back to the skeleton at once: the press is answered, not left hanging.
            setFailed(false);
            setReloadTick((n) => n + 1);
          }}
        />
      </>
    );
  }
  if (buildings && buildings.length === 0) {
    return (
      <>
        {header}
        <EmptyState
          title={t("editor.noBuildings")}
          text={t("editor.noBuildingsText")}
          action={
            <AddBuildingForm
              open={addingBuilding}
              name={newBuildingName}
              busy={addBuildingBusy}
              error={addBuildingError}
              onOpen={() => setAddingBuilding(true)}
              onNameChange={setNewBuildingName}
              onSubmit={addBuilding}
              onCancel={() => {
                setAddingBuilding(false);
                setAddBuildingError(null);
                setNewBuildingName("");
              }}
            />
          }
        />
      </>
    );
  }
  if (!buildings || !draft) {
    return (
      <>
        {header}
        <EditorSkeleton />
      </>
    );
  }

  const buildingName = buildings.find((b) => b.id === building)?.name ?? "";
  const buildingLink = buildings.find((b) => b.id === building)?.maps_url ?? null;
  const iconButton =
    "grid min-h-control min-w-control place-items-center rounded-md px-10 text-small font-semibold text-ink inset-ring inset-ring-line transition-[background-color,scale] duration-state hover:bg-paper focus-visible:outline-2 focus-visible:outline-signal active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-45 disabled:active:scale-100";
  const total = change.added + change.changed + change.removed;

  return (
    <div data-editor className="grid gap-12">
      {header}
      <div className="flex flex-wrap items-center gap-8">
        {buildings.length > 1 ? (
          <label className="flex items-center gap-8 text-small font-medium text-sub">
            <span className="sr-only">{t("editor.building")}</span>
            <select
              value={building ?? ""}
              onChange={(event) => {
                setBuildingId(event.target.value);
                setFloor(1);
              }}
              className="h-control w-[15rem] truncate rounded-md border border-field bg-surface px-8 text-body text-ink focus-visible:outline-2 focus-visible:outline-signal"
            >
              {buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {building ? (
          <BuildingActions
            name={buildingName}
            renaming={renamingBuilding}
            renameValue={renameValue}
            renameBusy={renameBusy}
            renameError={renameError}
            deleteBusy={deleteBusy}
            onRename={() => {
              setRenameValue(buildingName);
              setLinkingBuilding(false);
              setRenamingBuilding(true);
            }}
            hasLink={Boolean(buildingLink)}
            linking={linkingBuilding}
            linkValue={linkValue}
            linkBusy={linkBusy}
            linkError={linkError}
            onLink={() => {
              setLinkValue(buildingLink ?? "");
              setLinkError(null);
              setRenamingBuilding(false);
              setLinkingBuilding(true);
            }}
            onLinkValueChange={setLinkValue}
            onLinkSubmit={saveBuildingLink}
            onLinkCancel={() => {
              setLinkingBuilding(false);
              setLinkError(null);
            }}
            onRenameValueChange={setRenameValue}
            onRenameSubmit={renameCurrentBuilding}
            onRenameCancel={() => {
              setRenamingBuilding(false);
              setRenameError(null);
            }}
            onDelete={deleteCurrentBuilding}
          />
        ) : null}
        <AddBuildingForm
          open={addingBuilding}
          name={newBuildingName}
          busy={addBuildingBusy}
          error={addBuildingError}
          onOpen={() => setAddingBuilding(true)}
          onNameChange={setNewBuildingName}
          onSubmit={addBuilding}
          onCancel={() => {
            setAddingBuilding(false);
            setAddBuildingError(null);
            setNewBuildingName("");
          }}
        />
        <span className="mx-4 h-24 w-px bg-line" aria-hidden="true" />
        <FloorSwitcher floors={floors} value={floor} onChange={setFloor} />
        <button
          type="button"
          onClick={() => {
            const next = (floors.at(-1) ?? 0) + 1;
            setExtraFloors((all) => ({
              ...all,
              [building ?? ""]: [...(all[building ?? ""] ?? []), next],
            }));
            setFloor(next);
          }}
          aria-label={t("editor.addFloor")}
          title={t("editor.addFloor")}
          className={cx(iconButton, "text-[18px]")}
        >
          <span aria-hidden="true">+</span>
        </button>
        <span className="mx-4 h-24 w-px bg-line" aria-hidden="true" />
        <button
          type="button"
          onClick={() => update(undo)}
          disabled={doc.past.length === 0}
          title={t("editor.shortcut", { name: t("editor.undo"), key: "Ctrl+Z" })}
          className={iconButton}
        >
          {t("editor.undo")}
        </button>
        <button
          type="button"
          onClick={() => update(redo)}
          disabled={doc.future.length === 0}
          title={t("editor.shortcut", { name: t("editor.redo"), key: "Ctrl+Shift+Z" })}
          className={iconButton}
        >
          {t("editor.redo")}
        </button>
        <span className="ml-auto text-small text-sub tabular-nums" aria-live="polite">
          {draft.auto ? null : total === 0 ? t("editor.noChanges") : t("editor.changes", change)}
        </span>
        <button
          type="button"
          onClick={() => void saveFloor()}
          disabled={!thisDirty && save !== "saving"}
          aria-busy={save === "saving"}
          className={cx(
            buttonClass("primary", "min-w-[9.5rem]"),
            "disabled:bg-muted disabled:text-sub",
            save === "saved" && "bg-free text-on-signal",
          )}
        >
          {save === "saving" ? <SpinnerIcon className="animate-spin" /> : null}
          {save === "saved" ? <CheckIcon /> : null}
          <span>
            {save === "saving"
              ? t("editor.saving")
              : save === "saved"
                ? t("editor.saved")
                : t("editor.save")}
          </span>
        </button>
      </div>
      {draft.auto || ["conflict", "invalid", "error"].includes(save) ? (
        <p
          ref={statusRef}
          role={draft.auto ? undefined : "alert"}
          className={cx(
            "flex flex-wrap items-center gap-12 rounded-md px-12 py-8 text-small",
            draft.auto
              ? "bg-signal-tint text-ink"
              : "bg-[color-mix(in_srgb,var(--nova-color-busy)_10%,var(--nova-color-surface))] text-ink",
          )}
        >
          <span>
            {save === "conflict"
              ? t("editor.conflict")
              : save === "invalid"
                ? t(INVALID_MESSAGE_KEYS[invalidCode ?? ""] ?? "editor.invalid")
                : save === "error"
                  ? t("editor.saveError")
                  : t("editor.draft")}
          </span>
          {save === "conflict" ? (
            <button
              type="button"
              onClick={() => void reloadFloor()}
              className={buttonClass("secondary", "min-h-control py-4")}
            >
              {t("editor.reload")}
            </button>
          ) : null}
        </p>
      ) : null}
      <div className="grid h-[max(34rem,calc(100dvh-15rem))] grid-cols-[15rem_minmax(0,1fr)_17rem] overflow-hidden rounded-lg bg-surface inset-ring inset-ring-line">
        <aside
          aria-label={t("editor.layers")}
          className="grid min-h-0 grid-rows-[auto_minmax(0,1fr)] border-r border-line"
        >
          <ToolPanel tool={tool} onTool={setTool} onAddAtCenter={addAtCenter} />
          <LayersPanel
            shapes={doc.shapes}
            selection={ids}
            nameOf={nameOf}
            onSelect={(next, add) => update((d) => select(d, next, add))}
            unplaced={unplaced}
            onPlace={placeRoom}
          />
        </aside>
        <div className="relative min-w-0">
          <EditorCanvas
            ref={canvas}
            title={t("editor.canvas", { building: buildingName, floor })}
            hint={t("editor.canvasHint")}
            shapes={doc.shapes}
            selection={ids}
            floorKey={key}
            tool={tool}
            place={place}
            newLabel={t("plan.kind.label")}
            onSelect={(next, add) => update((d) => select(d, next, add))}
            onCommit={(shapes) => update((d) => commit(d, shapes))}
            onCreate={create}
          />
          <div className="nova-glass absolute right-12 bottom-12 flex overflow-hidden rounded-lg inset-ring inset-ring-line">
            {[
              [t("map.zoomOut"), "−", () => canvas.current?.zoomBy(1 / 1.4)],
              [t("map.fit"), t("map.fit"), () => canvas.current?.fit()],
              [t("map.zoomIn"), "+", () => canvas.current?.zoomBy(1.4)],
            ].map(([label, text, run]) => (
              <button
                key={String(label)}
                type="button"
                aria-label={String(label)}
                title={String(label)}
                onClick={run as () => void}
                className="min-h-control min-w-control border-l border-line px-10 text-small font-semibold text-ink transition-[background-color,scale] duration-state first:border-l-0 hover:bg-paper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal active:scale-[0.96]"
              >
                <span aria-hidden="true">{String(text)}</span>
              </button>
            ))}
          </div>
        </div>
        <aside
          aria-label={t("editor.properties")}
          className="min-h-0 overflow-y-auto border-l border-line"
        >
          <h2 className="px-12 pt-12 pb-6 text-small font-semibold text-sub">
            {t("editor.properties")}
          </h2>
          <Inspector
            picked={picked}
            rooms={choices}
            onPatch={(patch) =>
              update((d) =>
                commit(
                  d,
                  patchShapes(d.shapes, d.selection, () => patch),
                ),
              )
            }
            onLink={(roomId) => {
              const id = ids[0];
              if (id) update((d) => linkRoom(d, id, roomId));
            }}
            onCreateRoom={createRoomAndLink}
            newRoomName={newRoomName}
            onNewRoomNameChange={setNewRoomName}
            createRoomBusy={createRoomBusy}
            createRoomError={createRoomError}
            onDeleteRoom={deleteRoomAndUnlink}
            onReorder={(direction) => {
              const id = ids[0];
              if (id) update((d) => reorder(d, id, direction));
            }}
            onDuplicate={() => update((d) => duplicate(d, d.selection))}
            onRemove={() => update((d) => removeShapes(d, d.selection))}
            onAlign={(to) => update((d) => align(d, d.selection, to))}
            canRaise={picked.length === 1 && doc.shapes.at(-1)?.id !== ids[0]}
            canLower={picked.length === 1 && doc.shapes[0]?.id !== ids[0]}
          />
        </aside>
      </div>
    </div>
  );
}

interface AddBuildingFormProps {
  open: boolean;
  name: string;
  busy: boolean;
  error: string | null;
  onOpen: () => void;
  onNameChange: (name: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

/** The "add corpus" toolbar control: a button, or (open) a name field with Create/Cancel. */
function AddBuildingForm({
  open,
  name,
  busy,
  error,
  onOpen,
  onNameChange,
  onSubmit,
  onCancel,
}: AddBuildingFormProps) {
  const t = useT();
  if (!open) {
    return (
      <button type="button" onClick={onOpen} className={buttonClass("secondary")}>
        {t("editor.addBuilding")}
      </button>
    );
  }
  return (
    <form
      className="flex flex-wrap items-center gap-8"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label className="flex items-center gap-8 text-small font-medium text-sub">
        <span className="sr-only">{t("editor.addBuildingName")}</span>
        <input
          autoFocus
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          placeholder={t("editor.addBuildingName")}
          maxLength={255}
          className="h-control w-[15rem] rounded-md border border-field bg-surface px-8 text-body text-ink focus-visible:outline-2 focus-visible:outline-signal"
        />
      </label>
      <button
        type="submit"
        disabled={busy || name.trim().length === 0}
        className={buttonClass("primary")}
      >
        {busy ? <SpinnerIcon className="animate-spin" /> : null}
        {t("editor.addBuildingCreate")}
      </button>
      <button type="button" onClick={onCancel} className={buttonClass("quiet")}>
        {t("action.cancel")}
      </button>
      {error ? (
        <p role="alert" className="w-full text-small font-medium text-busy">
          {error}
        </p>
      ) : null}
    </form>
  );
}

interface BuildingActionsProps {
  name: string;
  renaming: boolean;
  renameValue: string;
  renameBusy: boolean;
  renameError: string | null;
  deleteBusy: boolean;
  onRename: () => void;
  onRenameValueChange: (name: string) => void;
  onRenameSubmit: () => void;
  onRenameCancel: () => void;
  onDelete: () => void;
  hasLink: boolean;
  linking: boolean;
  linkValue: string;
  linkBusy: boolean;
  linkError: string | null;
  onLink: () => void;
  onLinkValueChange: (link: string) => void;
  onLinkSubmit: () => void;
  onLinkCancel: () => void;
}

/** Rename, map link and delete for the selected building: quiet buttons, or the field being edited. */
function BuildingActions({
  name,
  renaming,
  renameValue,
  renameBusy,
  renameError,
  deleteBusy,
  onRename,
  onRenameValueChange,
  onRenameSubmit,
  onRenameCancel,
  onDelete,
  hasLink,
  linking,
  linkValue,
  linkBusy,
  linkError,
  onLink,
  onLinkValueChange,
  onLinkSubmit,
  onLinkCancel,
}: BuildingActionsProps) {
  const t = useT();
  if (linking) {
    return (
      <form
        noValidate
        className="flex flex-wrap items-center gap-8"
        onSubmit={(event) => {
          event.preventDefault();
          onLinkSubmit();
        }}
      >
        <label className="flex items-center gap-8 text-small font-medium text-sub">
          <span className="sr-only">{t("editor.mapLinkLabel", { name })}</span>
          <input
            autoFocus
            type="url"
            inputMode="url"
            value={linkValue}
            onChange={(event) => onLinkValueChange(event.target.value)}
            maxLength={512}
            placeholder="https://2gis.kz/…"
            aria-invalid={linkError ? true : undefined}
            className="h-control w-[22rem] max-w-full rounded-md border border-field bg-surface px-8 text-body text-ink focus-visible:outline-2 focus-visible:outline-signal"
          />
        </label>
        <button type="submit" disabled={linkBusy} className={buttonClass("primary")}>
          {linkBusy ? <SpinnerIcon className="animate-spin" /> : null}
          {t("editor.renameBuildingSave")}
        </button>
        <button type="button" onClick={onLinkCancel} className={buttonClass("quiet")}>
          {t("action.cancel")}
        </button>
        <p
          className={cx("w-full text-small", linkError ? "font-medium text-busy" : "text-sub")}
          role={linkError ? "alert" : undefined}
        >
          {linkError ?? t("editor.mapLinkHint")}
        </p>
      </form>
    );
  }
  if (renaming) {
    return (
      <form
        className="flex flex-wrap items-center gap-8"
        onSubmit={(event) => {
          event.preventDefault();
          onRenameSubmit();
        }}
      >
        <label className="flex items-center gap-8 text-small font-medium text-sub">
          <span className="sr-only">{t("editor.addBuildingName")}</span>
          <input
            autoFocus
            value={renameValue}
            onChange={(event) => onRenameValueChange(event.target.value)}
            maxLength={255}
            className="h-control w-[15rem] rounded-md border border-field bg-surface px-8 text-body text-ink focus-visible:outline-2 focus-visible:outline-signal"
          />
        </label>
        <button
          type="submit"
          disabled={renameBusy || renameValue.trim().length === 0}
          className={buttonClass("primary")}
        >
          {renameBusy ? <SpinnerIcon className="animate-spin" /> : null}
          {t("editor.renameBuildingSave")}
        </button>
        <button type="button" onClick={onRenameCancel} className={buttonClass("quiet")}>
          {t("action.cancel")}
        </button>
        {renameError ? (
          <p role="alert" className="w-full text-small font-medium text-busy">
            {renameError}
          </p>
        ) : null}
      </form>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={onRename}
        title={t("editor.renameBuildingHint", { name })}
        className={buttonClass("quiet")}
      >
        {t("editor.renameBuilding")}
      </button>
      <button
        type="button"
        onClick={onLink}
        title={t("editor.mapLinkLabel", { name })}
        className={buttonClass("quiet")}
      >
        {t(hasLink ? "editor.mapLinkEdit" : "editor.mapLinkAdd")}
      </button>
      <button
        type="button"
        onClick={onDelete}
        disabled={deleteBusy}
        title={t("editor.deleteBuildingHint", { name })}
        className={cx(buttonClass("quiet"), "text-busy")}
      >
        {deleteBusy ? <SpinnerIcon className="animate-spin" /> : null}
        {t("editor.deleteBuilding")}
      </button>
    </>
  );
}
