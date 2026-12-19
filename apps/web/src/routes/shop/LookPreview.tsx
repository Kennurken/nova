import type { ReactNode } from "react";
import type { Look } from "./catalog";

const text = "fill-sub";
const plate = "fill-plate";
const card = "fill-surface stroke-line-strong";

/** Lines of text: a title and what follows it. */
function Lines({ x, y, w }: { x: number; y: number; w: number }) {
  return (
    <>
      <rect x={x} y={y} width={w * 0.6} height="4" rx="1" className="fill-ink" />
      <rect x={x} y={y + 7} width={w} height="2.5" rx="1" className={text} />
    </>
  );
}

const DRAWINGS: Record<Look, ReactNode> = {
  minimal: (
    <>
      <Lines x={50} y={10} w={60} />
      <Lines x={50} y={29} w={60} />
      <Lines x={50} y={48} w={60} />
    </>
  ),
  grid: [0, 1, 2].map((i) => (
    <g key={i}>
      <rect x={10 + i * 48} y="9" width="44" height="46" rx="3" className={card} />
      <rect x={10 + i * 48} y="9" width="44" height="24" rx="3" className={plate} />
      <Lines x={15 + i * 48} y={39} w={32} />
    </g>
  )),
  magazine: (
    <>
      <rect x="10" y="9" width="86" height="46" rx="3" className="fill-signal" />
      <rect x="17" y="38" width="52" height="6" rx="1" className="fill-on-signal" />
      <rect x="17" y="47" width="36" height="2.5" rx="1" className="fill-on-signal" />
      <Lines x={104} y={12} w={46} />
      <Lines x={104} y={34} w={46} />
    </>
  ),
  gallery: [0, 1].map((i) => (
    <g key={i}>
      <rect x={10 + i * 112} y="9" width="106" height="46" rx="3" className={card} />
      <rect x={10 + i * 112} y="9" width="106" height="28" rx="3" className={plate} />
      <Lines x={17 + i * 112} y={42} w={70} />
    </g>
  )),
};

/** What the portfolio will look like, drawn small: the same composition as `Projects`. */
export function LookPreview({ look }: { look: Look }) {
  return (
    <svg
      aria-hidden="true"
      data-testid={`look-${look}`}
      viewBox="0 0 160 64"
      className="block w-full rounded-sm bg-paper"
    >
      {DRAWINGS[look]}
    </svg>
  );
}
