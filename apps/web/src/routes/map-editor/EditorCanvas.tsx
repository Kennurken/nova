import type { PlanShape, PlanShapeKind } from "@nova/api-client";
import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from "react";
import { cx } from "../../lib/cx";
import { useLocale } from "../../lib/i18n";
import { prefersReducedMotion } from "../../lib/motion";
import { boundsOf, contains, intersects, metres, type Rect } from "../../lib/plan/geometry";
import { PlanViewport, type Matrix } from "../../lib/plan/viewport";
import { PlanDefs, PlanShapes, type PlaceInfo } from "../map/PlanShapes";
import { MIN_SIZE, makeShape } from "./editorState";
import { snapMove, snapResize, type Edge, type Guide } from "./snapping";
import "./editor.css";

export type Tool = "select" | "hand" | PlanShapeKind;

/** Snap distance and the drag threshold, in screen pixels. */
const SNAP_PX = 6;
const DRAG_PX = 3;
const HANDLE_PX = 9;

const HANDLES: { edges: Edge[]; fx: number; fy: number; cursor: string }[] = [
  { edges: ["left", "top"], fx: 0, fy: 0, cursor: "nwse-resize" },
  { edges: ["top"], fx: 0.5, fy: 0, cursor: "ns-resize" },
  { edges: ["right", "top"], fx: 1, fy: 0, cursor: "nesw-resize" },
  { edges: ["right"], fx: 1, fy: 0.5, cursor: "ew-resize" },
  { edges: ["right", "bottom"], fx: 1, fy: 1, cursor: "nwse-resize" },
  { edges: ["bottom"], fx: 0.5, fy: 1, cursor: "ns-resize" },
  { edges: ["left", "bottom"], fx: 0, fy: 1, cursor: "nesw-resize" },
  { edges: ["left"], fx: 0, fy: 0.5, cursor: "ew-resize" },
];

type Session =
  | {
      kind: "move";
      start: { x: number; y: number };
      ids: string[];
      moved: boolean;
      clicked: string;
      add: boolean;
    }
  | { kind: "resize"; start: { x: number; y: number }; id: string; edges: Edge[]; base: Rect }
  | { kind: "marquee"; start: { x: number; y: number }; add: boolean; base: string[] }
  | { kind: "draw"; start: { x: number; y: number }; shape: PlanShapeKind; moved: boolean };

export interface EditorCanvasHandle {
  /** Plan point in the middle of what is visible: where keyboard-added shapes land. */
  center: () => { x: number; y: number };
  zoomBy: (factor: number) => void;
  fit: () => void;
}

export interface EditorCanvasProps {
  title: string;
  hint: string;
  shapes: readonly PlanShape[];
  selection: readonly string[];
  /** Changes when another floor is opened: the view refits. */
  floorKey: string;
  tool: Tool;
  place: (shape: PlanShape) => PlaceInfo;
  onSelect: (ids: string[], add: boolean) => void;
  /** A finished drag or resize: the shapes as they now are, one history step. */
  onCommit: (shapes: PlanShape[]) => void;
  onCreate: (shape: PlanShape) => void;
  /** Label for a new `label` shape. */
  newLabel: string;
  ref?: Ref<EditorCanvasHandle>;
}

/**
 * The editor's canvas (U5): the floor drawn with the map's own shapes, plus a screen-space
 * layer with selection, eight handles, snap guides, the selection marquee and the size of
 * what is being drawn. The plan pans with space, the hand tool or the middle button;
 * the wheel scrolls it, Ctrl or ⌘ with the wheel zooms. Alt drops snapping.
 */
export function EditorCanvas({
  title,
  hint,
  shapes,
  selection,
  floorKey,
  tool,
  place,
  onSelect,
  onCommit,
  onCreate,
  newLabel,
  ref,
}: EditorCanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const groupRef = useRef<SVGGElement>(null);
  const toolRef = useRef(tool);
  const spaceRef = useRef(false);
  const [spaceDown, setSpaceDown] = useState(false);
  const [viewport] = useState(
    () =>
      new PlanViewport({
        reduced: prefersReducedMotion,
        wheel: "hold",
        alwaysFit: true,
        freePan: true,
      }),
  );
  const [moving, setMoving] = useState(false);
  const session = useRef<Session | null>(null);
  const [preview, setPreview] = useState<PlanShape[] | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [draft, setDraft] = useState<Rect | null>(null);

  useLayoutEffect(() => {
    toolRef.current = tool;
  }, [tool]);

  useLayoutEffect(() => {
    viewport.setCanPan(
      (event) => toolRef.current === "hand" || spaceRef.current || event.button === 1,
    );
  }, [viewport]);

  useLayoutEffect(() => {
    const svg = svgRef.current;
    const group = groupRef.current;
    if (!svg || !group) return;
    viewport.setRenderer(({ x, y, k }) => {
      group.setAttribute("transform", `translate(${x} ${y}) scale(${k})`);
    });
    const measure = () => viewport.setSize(svg.clientWidth, svg.clientHeight);
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(svg);
    const detach = viewport.attach(svg);
    return () => {
      observer?.disconnect();
      detach();
    };
  }, [viewport]);

  // Space held: the hand, as in every design tool.
  useLayoutEffect(() => {
    const typing = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
    const down = (event: KeyboardEvent) => {
      if (event.code !== "Space" || typing(event.target) || event.repeat) return;
      // Inside the editor, or on something around it (the page, the main area).
      const target = event.target;
      const editor = svgRef.current?.closest("[data-editor]");
      const inEditor =
        target instanceof Node &&
        Boolean(editor && (editor.contains(target) || target.contains(editor)));
      if (!inEditor || target instanceof HTMLButtonElement) return;
      event.preventDefault();
      spaceRef.current = true;
      setSpaceDown(true);
    };
    const up = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      spaceRef.current = false;
      setSpaceDown(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  // A new floor: fit what is drawn, or a 40 × 20 m sheet if nothing is.
  const fitted = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (fitted.current === floorKey) return;
    fitted.current = floorKey;
    const box = boundsOf(shapes) ?? { x: 0, y: 0, w: 400, h: 200 };
    viewport.setContent({ x: box.x - 20, y: box.y - 20, w: box.w + 40, h: box.h + 40 });
  });

  useImperativeHandle(
    ref,
    () => ({
      center: () => {
        const v = viewport.view;
        return { x: v.cx, y: v.cy };
      },
      zoomBy: (factor) => viewport.zoomBy(factor),
      fit: () => viewport.fit(),
    }),
    [viewport],
  );

  const drawn = preview ?? shapes;

  function planPoint(event: { clientX: number; clientY: number }) {
    const box = svgRef.current?.getBoundingClientRect();
    return viewport.toPlan(event.clientX - (box?.left ?? 0), event.clientY - (box?.top ?? 0));
  }

  function shapeAt(x: number, y: number): PlanShape | null {
    for (let i = shapes.length - 1; i >= 0; i--) {
      const shape = shapes[i];
      if (shape && contains(shape, x, y)) return shape;
    }
    return null;
  }

  function onPointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || tool === "hand" || spaceRef.current) return;
    const point = planPoint(event);
    const target = event.target as Element;
    const handle = target.closest<SVGElement>("[data-handle]");
    event.currentTarget.setPointerCapture(event.pointerId);
    if (handle) {
      const id = handle.dataset["shape"] ?? "";
      const base = shapes.find((s) => s.id === id);
      if (!base) return;
      session.current = {
        kind: "resize",
        start: point,
        id,
        edges: (handle.dataset["handle"] ?? "").split(",") as Edge[],
        base,
      };
      return;
    }
    if (tool !== "select") {
      session.current = { kind: "draw", start: point, shape: tool, moved: false };
      return;
    }
    const hit = shapeAt(point.x, point.y);
    if (hit) {
      const add = event.shiftKey;
      const already = selection.includes(hit.id);
      if (!already || add) onSelect([hit.id], add);
      const ids = add
        ? already
          ? selection.filter((id) => id !== hit.id)
          : [...selection, hit.id]
        : already
          ? [...selection]
          : [hit.id];
      session.current = { kind: "move", start: point, ids, moved: false, clicked: hit.id, add };
      return;
    }
    session.current = {
      kind: "marquee",
      start: point,
      add: event.shiftKey,
      base: event.shiftKey ? [...selection] : [],
    };
  }

  function onPointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    const s = session.current;
    if (!s) return;
    const point = planPoint(event);
    const k = viewport.view.k;
    const threshold = SNAP_PX / k;
    const free = event.altKey;
    const dx = point.x - s.start.x;
    const dy = point.y - s.start.y;
    const far = Math.hypot(dx, dy) * k >= DRAG_PX;

    if (s.kind === "move") {
      if (!s.moved && !far) return;
      if (!s.moved) setMoving(true);
      s.moved = true;
      const group = shapes.filter((shape) => s.ids.includes(shape.id));
      const box = boundsOf(group);
      if (!box) return;
      const others = shapes.filter((shape) => !s.ids.includes(shape.id));
      const landed = snapMove(
        { ...box, x: Math.max(0, box.x + dx), y: Math.max(0, box.y + dy) },
        others,
        threshold,
        free,
      );
      const ox = landed.x - box.x;
      const oy = landed.y - box.y;
      setPreview(
        shapes.map((shape) =>
          s.ids.includes(shape.id) ? { ...shape, x: shape.x + ox, y: shape.y + oy } : shape,
        ),
      );
      setGuides(landed.guides);
    } else if (s.kind === "resize") {
      const b = s.base;
      let { x, y, w, h } = b;
      if (s.edges.includes("left")) {
        x = Math.min(b.x + dx, b.x + b.w - MIN_SIZE);
        w = b.x + b.w - x;
      }
      if (s.edges.includes("right")) w = Math.max(MIN_SIZE, b.w + dx);
      if (s.edges.includes("top")) {
        y = Math.min(b.y + dy, b.y + b.h - MIN_SIZE);
        h = b.y + b.h - y;
      }
      if (s.edges.includes("bottom")) h = Math.max(MIN_SIZE, b.h + dy);
      const others = shapes.filter((shape) => shape.id !== s.id);
      const out = snapResize(
        { x: Math.max(0, x), y: Math.max(0, y), w, h },
        s.edges,
        others,
        threshold,
        free,
      );
      const r = out.rect;
      setPreview(
        shapes.map((shape) =>
          shape.id === s.id
            ? { ...shape, x: r.x, y: r.y, w: Math.max(MIN_SIZE, r.w), h: Math.max(MIN_SIZE, r.h) }
            : shape,
        ),
      );
      setGuides(out.guides);
    } else if (s.kind === "marquee") {
      if (!far && !marquee) return;
      const rect = {
        x: Math.min(s.start.x, point.x),
        y: Math.min(s.start.y, point.y),
        w: Math.abs(dx),
        h: Math.abs(dy),
      };
      setMarquee(rect);
      const inside = shapes.filter((shape) => intersects(shape, rect)).map((shape) => shape.id);
      onSelect([...new Set([...s.base, ...inside])], false);
    } else {
      if (!s.moved && !far) return;
      s.moved = true;
      const corner = { x: Math.min(s.start.x, point.x), y: Math.min(s.start.y, point.y) };
      const out = snapResize(
        { ...corner, w: Math.abs(dx), h: Math.abs(dy) },
        ["left", "top", "right", "bottom"],
        shapes,
        threshold,
        free,
      );
      setDraft(out.rect);
      setGuides(out.guides);
    }
  }

  function onPointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    const s = session.current;
    session.current = null;
    if (!s) return;
    if (s.kind === "move") {
      if (s.moved && preview) onCommit(preview);
      else if (!s.add && selection.length > 1) onSelect([s.clicked], false);
    } else if (s.kind === "resize") {
      if (preview) onCommit(preview);
    } else if (s.kind === "marquee") {
      if (!marquee && !s.add) onSelect([], false);
    } else {
      const label = s.shape === "label" ? newLabel : null;
      const shape =
        s.moved && draft && draft.w >= MIN_SIZE && draft.h >= MIN_SIZE
          ? makeShape(s.shape, draft, label)
          : makeShape(s.shape, planPoint(event), label);
      onCreate(shape);
    }
    setPreview(null);
    setMoving(false);
    setGuides([]);
    setMarquee(null);
    setDraft(null);
  }

  const cursor =
    tool === "hand" || spaceDown
      ? "cursor-grab active:cursor-grabbing"
      : tool === "select"
        ? "cursor-default"
        : "cursor-crosshair";

  return (
    <div className="relative size-full overflow-hidden bg-grad-tile">
      <svg
        ref={svgRef}
        role="img"
        aria-label={title}
        aria-describedby="nova-editor-hint"
        className={cx("nova-plan absolute inset-0 block size-full", cursor)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <PlanDefs />
        <g ref={groupRef}>
          <rect x={-2000} y={-2000} width={6000} height={4000} fill="url(#nova-plan-dots)" />
          <PlanShapes shapes={drawn} place={place} />
        </g>
        <Overlay
          viewport={viewport}
          shapes={drawn}
          selection={selection}
          guides={guides}
          marquee={marquee}
          draft={draft}
          showHandles={!moving}
        />
      </svg>
      <p id="nova-editor-hint" className="sr-only">
        {hint}
      </p>
    </div>
  );
}

/**
 * Everything drawn in screen pixels: it follows the view on every frame but keeps its
 * own size, so handles stay 9 px and lines one pixel at any zoom.
 */
function Overlay({
  viewport,
  shapes,
  selection,
  guides,
  marquee,
  draft,
  showHandles,
}: {
  viewport: PlanViewport;
  shapes: readonly PlanShape[];
  selection: readonly string[];
  guides: readonly Guide[];
  marquee: Rect | null;
  draft: Rect | null;
  showHandles: boolean;
}) {
  const { t, locale } = useLocale();
  const view = useSyncExternalStore(
    (onChange) => viewport.subscribe(onChange),
    () => viewport.view,
    () => viewport.view,
  );
  const m: Matrix = viewport.toMatrix(view);
  const sx = (x: number) => m.x + x * m.k;
  const sy = (y: number) => m.y + y * m.k;
  const box = (r: Rect) => ({ x: sx(r.x), y: sy(r.y), width: r.w * m.k, height: r.h * m.k });
  const picked = shapes.filter((s) => selection.includes(s.id));
  const single = picked.length === 1 ? picked[0] : null;
  const sizeOf = (r: Rect) => t("editor.size", { w: metres(r.w, locale), h: metres(r.h, locale) });
  const sizeTarget = draft ?? single;

  return (
    <g className="nova-editor-overlay">
      {picked.map((s) => (
        <rect key={s.id} {...box(s)} className="nova-sel" />
      ))}
      {picked.length > 1 ? (
        <rect {...box(boundsOf(picked) ?? { x: 0, y: 0, w: 0, h: 0 })} className="nova-sel-group" />
      ) : null}
      {guides.map((g, i) =>
        g.axis === "x" ? (
          <line
            key={i}
            x1={sx(g.at)}
            x2={sx(g.at)}
            y1={sy(g.from)}
            y2={sy(g.to)}
            className="nova-guide"
          />
        ) : (
          <line
            key={i}
            y1={sy(g.at)}
            y2={sy(g.at)}
            x1={sx(g.from)}
            x2={sx(g.to)}
            className="nova-guide"
          />
        ),
      )}
      {marquee ? <rect {...box(marquee)} className="nova-marquee" /> : null}
      {draft ? <rect {...box(draft)} className="nova-draft" /> : null}
      {single && showHandles
        ? HANDLES.map((h) => (
            <rect
              key={h.edges.join(",")}
              data-handle={h.edges.join(",")}
              data-shape={single.id}
              x={sx(single.x + single.w * h.fx) - HANDLE_PX / 2}
              y={sy(single.y + single.h * h.fy) - HANDLE_PX / 2}
              width={HANDLE_PX}
              height={HANDLE_PX}
              rx={2}
              className="nova-handle"
              style={{ cursor: h.cursor }}
            />
          ))
        : null}
      {sizeTarget ? (
        <SizePill
          x={sx(sizeTarget.x + sizeTarget.w / 2)}
          y={sy(sizeTarget.y + sizeTarget.h) + 10}
          text={sizeOf(sizeTarget)}
        />
      ) : null}
    </g>
  );
}

function SizePill({ x, y, text }: { x: number; y: number; text: string }) {
  const width = text.length * 7 + 16;
  return (
    <g aria-hidden="true" transform={`translate(${x - width / 2} ${y})`} className="nova-size">
      <rect width={width} height={22} rx={6} />
      <text x={width / 2} y={15} textAnchor="middle">
        {text}
      </text>
    </g>
  );
}
