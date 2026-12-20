/**
 * The handful of glyphs the design system needs. They are plain geometry
 * (circle, chevron, tick) drawn on a 16 px grid in `currentColor`, so no
 * icon library is pulled in for U0. Swap for a library when screens need more.
 */
import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

const base = {
  width: 16,
  height: 16,
  viewBox: "0 0 16 16",
  fill: "none",
  "aria-hidden": true,
  focusable: false,
} as const;

export function SpinnerIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity="0.3" strokeWidth="2" />
      <path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path
        d="m4 6 4 4 4-4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AlertIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 4.75v3.75" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="8" cy="11" r="0.9" fill="currentColor" />
    </svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path
        d="m4 8.5 2.8 2.8L12 5.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <rect x="6" y="6" width="7" height="7" rx="1.25" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M10 6V4.25A1.25 1.25 0 0 0 8.75 3H4.25A1.25 1.25 0 0 0 3 4.25v4.5A1.25 1.25 0 0 0 4.25 10H6"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
}

export function HistoryIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <circle cx="8" cy="8.5" r="5.25" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M8 5.75V8.5l2.25 1.25"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M4.5 3.25 3 4.75m0 0L4.5 6.25M3 4.75h3.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Lesson type (DF3): the same three glyphs the map draws per room (`routes/map/PlanArt.tsx`),
 * at icon weight. Shape carries the meaning, not colour — there is no "lecture colour".
 */
const LESSON_TYPE_PATH = {
  lecture: "M2 3h12M3 3v7h10V3M8 10v3M5.5 13.5 8 11l2.5 2.5",
  practice:
    "M8 4.5C6.5 3.2 4.5 3 2 3v9c2.5 0 4.5.2 6 1.5 1.5-1.3 3.5-1.5 6-1.500V3c-2.5 0-4.5.2-6 1.500v9",
  lab: "M6 2.500h4M6.8 2.500v4L3.2 12.200a1 1 0 0 0 .85 1.300h7.900a1 1 0 0 0 .85-1.300L9.2 6.500v-4M5 10h6",
} as const;

export function LessonTypeIcon({
  kind,
  ...props
}: IconProps & { kind: keyof typeof LESSON_TYPE_PATH }) {
  return (
    <svg {...base} {...props}>
      <path
        d={LESSON_TYPE_PATH[kind]}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Room status shapes: the shape differs per status, so colour is never the only cue. */
export function StatusFreeIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <circle cx="8" cy="8" r="5" fill="currentColor" />
    </svg>
  );
}

export function StatusSoonIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <circle cx="8" cy="8" r="4.25" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 3a5 5 0 0 1 0 10Z" fill="currentColor" />
    </svg>
  );
}

export function StatusBusyIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <rect x="3" y="3" width="10" height="10" rx="2" fill="currentColor" />
    </svg>
  );
}

export function MapPinIcon(props: IconProps) {
  return (
    <svg {...base} {...props}>
      <path
        d="M8 14s4.5-4.37 4.5-7.75A4.5 4.5 0 0 0 3.5 6.25C3.5 9.63 8 14 8 14Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="6.25" r="1.5" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}
