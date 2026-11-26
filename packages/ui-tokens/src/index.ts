/**
 * Design tokens of direction A "Указатель" (docs/design/README.md).
 * One source of values for the web cabinets and the mobile app.
 * Light theme only: the dark palette is part of step U0.
 */

export const color = {
  paper: "#F5F7F8",
  surface: "#FFFFFF",
  ink: "#17212B",
  inkRaised: "#26323E",
  inkHover: "#212C37",
  onInk: "#DCE3E9",
  onInkSub: "#9FB0BF",
  sub: "#56636F",
  line: "#D9DFE4",
  lineStrong: "#C3CCD4",
  signal: "#1F5BD8",
  signalHover: "#174BB5",
  signalTint: "#EEF3FD",
  signalRing: "#D6E2FA",
  /** Fills, dots and stripes only: too weak for small text. Use `freeText`. */
  free: "#17845A",
  freeText: "#137450",
  busy: "#B4232C",
  /** Fills and dots only: too weak for small text. Use `soonText`. */
  soon: "#A86400",
  soonText: "#8F5800",
  planCorridor: "#ECEFF2",
  planWall: "#9AA6B1",
} as const;

export type ColorToken = keyof typeof color;

export const font = {
  family: '"Golos Text", system-ui, sans-serif',
  weight: { regular: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800 },
} as const;

/** Sizes in px. `lineHeight` is unitless, `letterSpacing` is in em. */
export const text = {
  body: { size: 15, lineHeight: 1.5, weight: 400 },
  small: { size: 13, lineHeight: 1.5, weight: 400 },
  sectionTitle: { size: 15, lineHeight: 1.5, weight: 700 },
  pageTitle: { size: 28, lineHeight: 1.15, weight: 700, letterSpacing: -0.02 },
  loginTitle: { size: 34, lineHeight: 1.1, weight: 700 },
  roomPlate: { size: 26, lineHeight: 1, weight: 800 },
  roomPlateLarge: { size: 44, lineHeight: 1, weight: 800 },
} as const;

export type TextToken = keyof typeof text;

/** Corner radius in px: `sm` chips and plates, `md` buttons and fields, `lg` panels. */
export const radius = { sm: 6, md: 8, lg: 10 } as const;

/** Spacing scale in px. */
export const space = [4, 6, 8, 10, 12, 16, 20, 24, 28, 32, 48] as const;

export type Space = (typeof space)[number];

/** Layout sizes in px. */
export const layout = {
  sidebarWidth: 232,
  contentPaddingY: 28,
  contentPaddingX: 32,
  floorSwitch: 48,
  minTouchTarget: 44,
} as const;

/** Breakpoints in px: below `stack` the sidebar moves to the top, below `phone` is a phone. */
export const breakpoint = { stack: 900, phone: 480 } as const;

export const focus = { width: 2, offset: 2, color: color.signal } as const;

const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/**
 * Tokens as CSS custom properties, for example `--zofu-color-signal-tint`.
 * The web app writes them to `:root`; mobile reads the objects directly.
 */
export function cssVariables(): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [name, value] of Object.entries(color)) vars[`--zofu-color-${kebab(name)}`] = value;
  for (const [name, value] of Object.entries(radius)) vars[`--zofu-radius-${name}`] = `${value}px`;
  for (const value of space) vars[`--zofu-space-${value}`] = `${value}px`;
  vars["--zofu-font-family"] = font.family;
  return vars;
}

/** The same variables as a ready `:root { ... }` block. */
export function cssText(selector = ":root"): string {
  const lines = Object.entries(cssVariables()).map(([name, value]) => `  ${name}: ${value};`);
  return `${selector} {\n${lines.join("\n")}\n}\n`;
}

function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG 2.2 contrast ratio between two `#RRGGBB` colours, from 1 to 21. */
export function contrastRatio(foreground: string, background: string): number {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
