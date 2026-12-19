/**
 * Design tokens of direction A "Указатель" (docs/design/README.md).
 * One source of values for the web cabinets and the mobile app.
 *
 * Colours are semantic: the same key means the same job in both themes.
 * `ink` is the main text colour; the dark sidebar and the door plates
 * have their own `rail*` and `plate*` keys so the dark theme can move them
 * independently of the text colour.
 */

const lightColor = {
  paper: "#F5F7F8",
  surface: "#FFFFFF",
  ink: "#17212B",
  sub: "#56636F",
  line: "#D9DFE4",
  lineStrong: "#C3CCD4",
  /** Border of inputs, selects and checkboxes: 3:1 against `surface` (WCAG 1.4.11). */
  field: "#808D99",
  signal: "#1F5BD8",
  signalHover: "#174BB5",
  signalTint: "#EEF3FD",
  signalRing: "#D6E2FA",
  /** Text and icons on a `signal` fill. */
  onSignal: "#FFFFFF",
  /** Fills, dots and stripes only: too weak for small text. Use `freeText`. */
  free: "#17845A",
  freeText: "#137450",
  busy: "#B4232C",
  /** Fills and dots only: too weak for small text. Use `soonText`. */
  soon: "#A86400",
  soonText: "#8F5800",
  /** Dark sidebar. */
  rail: "#17212B",
  railRaised: "#26323E",
  railHover: "#212C37",
  /** Dividers inside the sidebar only: decorative, not a control border. */
  railLine: "#2C3946",
  /** Border of controls in the sidebar: 3:1 against `rail` and `railRaised` (WCAG 1.4.11). */
  railField: "#71828F",
  onRail: "#DCE3E9",
  onRailSub: "#9FB0BF",
  /** Room number as a door plate. */
  plate: "#17212B",
  onPlate: "#FFFFFF",
  plateSub: "#9FB0BF",
  /** Skeleton blocks and disabled control fills. */
  muted: "#ECEFF2",
  planCorridor: "#ECEFF2",
  /** 3:1 against `planCorridor`: the floor plan is unreadable without its walls. */
  planWall: "#75828E",
  /**
   * Metals of places and shop frames: the same object in both themes. The fill is bright,
   * the edge is dark, so one of the two always stands out against the page.
   */
  gold: "#F2B92F",
  goldEdge: "#6E4700",
  silver: "#CED8E0",
  silverEdge: "#46535F",
  bronze: "#D99461",
  bronzeEdge: "#55290C",
} as const;

export type ColorToken = keyof typeof lightColor;
export type Palette = Readonly<Record<ColorToken, string>>;

/** Light theme, the one drawn in the mockup. */
export const color: Palette = lightColor;

/**
 * Dark theme, designed in step U0 (not drawn in the mockup).
 * Same graphite family as the light sidebar: the page steps down to a deep
 * graphite, panels sit one tone lighter, depth comes from lighter surfaces
 * rather than shadows. `signal` is lifted so links and focus stay readable;
 * text on a signal fill turns dark (`onSignal`).
 */
export const colorDark: Palette = {
  paper: "#10171E",
  surface: "#18212A",
  ink: "#E4E9EE",
  sub: "#9AA7B3",
  line: "#2A3541",
  lineStrong: "#3A4754",
  field: "#6C7A88",
  signal: "#7AA2F7",
  signalHover: "#9BB9FA",
  signalTint: "#1B2944",
  signalRing: "#2B4170",
  onSignal: "#0D1626",
  free: "#3FAE7C",
  freeText: "#5CC394",
  busy: "#F0757D",
  soon: "#D3962A",
  soonText: "#E2AD52",
  rail: "#0A0F14",
  railRaised: "#1B2530",
  railHover: "#141C25",
  railLine: "#1F2A35",
  railField: "#66788A",
  onRail: "#DCE3E9",
  onRailSub: "#8E9DAB",
  plate: "#2C3A48",
  onPlate: "#FFFFFF",
  plateSub: "#A9B7C4",
  muted: "#222C36",
  planCorridor: "#1C2630",
  planWall: "#6A7988",
  gold: "#F2B92F",
  goldEdge: "#6E4700",
  silver: "#CED8E0",
  silverEdge: "#46535F",
  bronze: "#D99461",
  bronzeEdge: "#55290C",
};

export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

export const palettes: Readonly<Record<Theme, Palette>> = { light: color, dark: colorDark };

/**
 * Gradients for the few big moments (greeting hero, key stat tiles, thin accents).
 * Built from the brand `signal` blue, a deep ink-blue and a cool teal: never purple or pink.
 * `stops` are the solid colours the hero gradient passes through; `onGrad` and `onGradSub`
 * must keep 4.5:1 against every one of them, in both themes (tested). Data stays flat.
 */
export interface Gradients {
  /** Solid colours inside `--grad-hero`: text on the hero is checked against each. */
  stops: Readonly<{ ink: string; signal: string; teal: string }>;
  /** Primary text on the hero. */
  onGrad: string;
  /** Secondary text on the hero. */
  onGradSub: string;
  /** Accent bar ends (non-text, 3:1 against `surface`). */
  accent: Readonly<{ from: string; to: string }>;
  /** Very faint tint at the top of a stat tile, fading into `surface`. */
  tile: Readonly<{ from: string; to: string }>;
  /** Colour of the soft hover glow, with alpha. */
  glow: string;
}

export const gradients: Readonly<Record<Theme, Gradients>> = {
  light: {
    stops: { ink: "#0B2358", signal: "#1F5BD8", teal: "#0A6577" },
    onGrad: "#FFFFFF",
    onGradSub: "#E6EDFB",
    accent: { from: "#1F5BD8", to: "#0E8FA6" },
    tile: { from: "#E9F0FD", to: "#FFFFFF" },
    glow: "rgba(31, 91, 216, 0.32)",
  },
  dark: {
    stops: { ink: "#0A1633", signal: "#1B3F94", teal: "#0B5566" },
    onGrad: "#FFFFFF",
    onGradSub: "#CFDBF3",
    accent: { from: "#7AA2F7", to: "#4FC3D9" },
    tile: { from: "#1C2B49", to: "#18212A" },
    glow: "rgba(122, 162, 247, 0.34)",
  },
};

const heroGradient = ({ stops }: Gradients) =>
  `radial-gradient(70% 120% at 92% 12%, ${stops.teal} 0%, transparent 78%), ` +
  `linear-gradient(125deg, ${stops.ink} 0%, ${stops.signal} 100%)`;

/** Same two stops as the hero, without its teal highlight: quieter, for a panel beside a form. */
const quietGradient = ({ stops }: Gradients) =>
  `linear-gradient(135deg, ${stops.ink} 0%, ${stops.signal} 100%)`;

/**
 * Gradient tokens as CSS custom properties, unprefixed so utilities read naturally:
 * `--grad-hero`, `--grad-quiet`, `--grad-tile`, `--grad-accent`, `--on-grad`, `--on-grad-sub`,
 * `--glow-signal`.
 */
export function gradientVariables(theme: Theme = "light"): Record<string, string> {
  return gradientSet(gradients[theme]);
}

function gradientSet(g: Gradients): Record<string, string> {
  return {
    "--grad-hero": heroGradient(g),
    "--grad-quiet": quietGradient(g),
    "--grad-tile": `linear-gradient(160deg, ${g.tile.from} 0%, ${g.tile.to} 72%)`,
    "--grad-accent": `linear-gradient(90deg, ${g.accent.from}, ${g.accent.to})`,
    "--on-grad": g.onGrad,
    "--on-grad-sub": g.onGradSub,
    "--glow-signal": g.glow,
  };
}

/**
 * Looks sold in the shop (DF7): a student's purchased theme recolours the accent, the
 * sidebar and the gradients. Text, page, panels and status colours stay, so a look never
 * changes what a colour means. Worn as `data-skin` on any element, in both themes.
 */
export const SKINS = ["midnight", "forest", "aurora", "cosmos"] as const;
export type Skin = (typeof SKINS)[number];

type SkinColor =
  | "signal"
  | "signalHover"
  | "signalTint"
  | "signalRing"
  | "onSignal"
  | "rail"
  | "railRaised"
  | "railHover"
  | "railLine";

export interface SkinLook {
  color: Readonly<Record<SkinColor, string>>;
  gradients: Gradients;
}

export const skins: Readonly<Record<Skin, Readonly<Record<Theme, SkinLook>>>> = {
  midnight: {
    light: {
      color: {
        signal: "#4338A8",
        signalHover: "#352B8C",
        signalTint: "#F0EFFB",
        signalRing: "#DAD7F5",
        onSignal: "#FFFFFF",
        rail: "#1B1740",
        railRaised: "#2A2559",
        railHover: "#231F4D",
        railLine: "#322C66",
      },
      gradients: {
        stops: { ink: "#14103F", signal: "#4338A8", teal: "#2B2470" },
        onGrad: "#FFFFFF",
        onGradSub: "#E6EDFB",
        accent: { from: "#4338A8", to: "#7A4FC0" },
        tile: { from: "#F0EFFB", to: "#FFFFFF" },
        glow: "rgba(67, 56, 168, 0.32)",
      },
    },
    dark: {
      color: {
        signal: "#A9A2F5",
        signalHover: "#C0BBF9",
        signalTint: "#25234A",
        signalRing: "#3B3873",
        onSignal: "#12102B",
        rail: "#0D0B21",
        railRaised: "#1F1B42",
        railHover: "#17142F",
        railLine: "#262150",
      },
      gradients: {
        stops: { ink: "#0B0926", signal: "#34298A", teal: "#241C63" },
        onGrad: "#FFFFFF",
        onGradSub: "#CFDBF3",
        accent: { from: "#A9A2F5", to: "#C9A2F5" },
        tile: { from: "#25234A", to: "#18212A" },
        glow: "rgba(169, 162, 245, 0.34)",
      },
    },
  },
  forest: {
    light: {
      color: {
        signal: "#4D6B12",
        signalHover: "#3D560C",
        signalTint: "#F2F6E6",
        signalRing: "#DCE7BF",
        onSignal: "#FFFFFF",
        rail: "#1C2610",
        railRaised: "#2B381B",
        railHover: "#253117",
        railLine: "#344322",
      },
      gradients: {
        stops: { ink: "#1C2A08", signal: "#4D6B12", teal: "#2F4A2A" },
        onGrad: "#FFFFFF",
        onGradSub: "#E6EDFB",
        accent: { from: "#4D6B12", to: "#8A6A00" },
        tile: { from: "#F2F6E6", to: "#FFFFFF" },
        glow: "rgba(77, 107, 18, 0.32)",
      },
    },
    dark: {
      color: {
        signal: "#B3CF6A",
        signalHover: "#C6DD8A",
        signalTint: "#263015",
        signalRing: "#3E4E20",
        onSignal: "#141B06",
        rail: "#0C1207",
        railRaised: "#1D2812",
        railHover: "#151D0D",
        railLine: "#242F17",
      },
      gradients: {
        stops: { ink: "#10190A", signal: "#3D5517", teal: "#20402F" },
        onGrad: "#FFFFFF",
        onGradSub: "#CFDBF3",
        accent: { from: "#B3CF6A", to: "#E0C060" },
        tile: { from: "#263015", to: "#18212A" },
        glow: "rgba(179, 207, 106, 0.34)",
      },
    },
  },
  aurora: {
    light: {
      color: {
        signal: "#0B6E7F",
        signalHover: "#085866",
        signalTint: "#E8F5F7",
        signalRing: "#C5E5EA",
        onSignal: "#FFFFFF",
        rail: "#0B2A33",
        railRaised: "#163A45",
        railHover: "#12333D",
        railLine: "#1E4652",
      },
      gradients: {
        stops: { ink: "#06323D", signal: "#0B6E7F", teal: "#4A3D9A" },
        onGrad: "#FFFFFF",
        onGradSub: "#E6EDFB",
        accent: { from: "#0B6E7F", to: "#6C4FC4" },
        tile: { from: "#E8F5F7", to: "#FFFFFF" },
        glow: "rgba(11, 110, 127, 0.32)",
      },
    },
    dark: {
      color: {
        signal: "#5FD0DE",
        signalHover: "#86DFE9",
        signalTint: "#14323A",
        signalRing: "#22525D",
        onSignal: "#06222A",
        rail: "#051317",
        railRaised: "#10282F",
        railHover: "#0B1D23",
        railLine: "#163239",
      },
      gradients: {
        stops: { ink: "#04222A", signal: "#0B5C6B", teal: "#3F3488" },
        onGrad: "#FFFFFF",
        onGradSub: "#CFDBF3",
        accent: { from: "#5FD0DE", to: "#A99BF5" },
        tile: { from: "#14323A", to: "#18212A" },
        glow: "rgba(95, 208, 222, 0.34)",
      },
    },
  },
  cosmos: {
    light: {
      color: {
        signal: "#9A2C8C",
        signalHover: "#7E2173",
        signalTint: "#FBEDF8",
        signalRing: "#F3CFEC",
        onSignal: "#FFFFFF",
        rail: "#270F33",
        railRaised: "#381B47",
        railHover: "#31163F",
        railLine: "#442554",
      },
      gradients: {
        stops: { ink: "#2A0A3A", signal: "#9A2C8C", teal: "#4A2FA0" },
        onGrad: "#FFFFFF",
        onGradSub: "#E6EDFB",
        accent: { from: "#9A2C8C", to: "#C2410C" },
        tile: { from: "#FBEDF8", to: "#FFFFFF" },
        glow: "rgba(154, 44, 140, 0.32)",
      },
    },
    dark: {
      color: {
        signal: "#EE9BE0",
        signalHover: "#F4B7EA",
        signalTint: "#3B1C39",
        signalRing: "#5E2E5A",
        onSignal: "#2A0B26",
        rail: "#13071A",
        railRaised: "#291434",
        railHover: "#1D0D27",
        railLine: "#32193F",
      },
      gradients: {
        stops: { ink: "#1A0626", signal: "#7A2270", teal: "#33207A" },
        onGrad: "#FFFFFF",
        onGradSub: "#CFDBF3",
        accent: { from: "#EE9BE0", to: "#FFB08A" },
        tile: { from: "#3B1C39", to: "#18212A" },
        glow: "rgba(238, 155, 224, 0.34)",
      },
    },
  },
};

const skinVariables = ({ color: own, gradients: g }: SkinLook): Record<string, string> => ({
  ...Object.fromEntries(
    Object.entries(own).map(([name, value]) => [`--nova-color-${kebab(name)}`, value]),
  ),
  ...gradientSet(g),
});

export const font = {
  family: '"Golos Text", system-ui, sans-serif',
  weight: { regular: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800 },
} as const;

/**
 * Sizes in px. `lineHeight` is unitless, `letterSpacing` is in em.
 *
 * Fluid steps (`display`, `headline`) also carry `min` and `fluid`: on the
 * web the size is `clamp(min, fluid, size)`; mobile uses `size` or `min`.
 * The landing steps (`display`, `headline`, `lead`, `plateXl`) bring their
 * weight into the utility, so `text-display` alone is the whole style; the
 * cabinet steps leave weight to `font-*` classes, as before FE0.
 */
export const text = {
  body: { size: 15, lineHeight: 1.5, weight: 400 },
  small: { size: 13, lineHeight: 1.5, weight: 400 },
  /** Table cells and dense lists. */
  table: { size: 14, lineHeight: 1.45, weight: 400 },
  /** Form controls on touch screens: 16 px keeps iOS from zooming in on focus. */
  control: { size: 16, lineHeight: 1.4, weight: 400 },
  /** Caption under a room number on a plate. */
  micro: { size: 11, lineHeight: 1.2, weight: 500 },
  sectionTitle: { size: 15, lineHeight: 1.5, weight: 700 },
  pageTitle: { size: 28, lineHeight: 1.15, weight: 700, letterSpacing: -0.02 },
  loginTitle: { size: 34, lineHeight: 1.1, weight: 700 },
  brand: { size: 22, lineHeight: 1.1, weight: 800, letterSpacing: -0.02 },
  roomPlate: { size: 26, lineHeight: 1, weight: 800, letterSpacing: -0.02 },
  roomPlateLarge: { size: 44, lineHeight: 1, weight: 800, letterSpacing: -0.03 },
  /** Hero heading on the landing. */
  display: {
    size: 72,
    min: 40,
    fluid: "6vw",
    lineHeight: 1.02,
    weight: 800,
    letterSpacing: -0.035,
  },
  /** Section headings on the landing, large empty states. */
  headline: {
    size: 44,
    min: 28,
    fluid: "3.4vw",
    lineHeight: 1.08,
    weight: 700,
    letterSpacing: -0.025,
  },
  /** Subheading under the hero and section headings. */
  lead: { size: 18, lineHeight: 1.5, weight: 400 },
  /** Door plate in the landing hero and on the map. */
  plateXl: { size: 64, lineHeight: 1, weight: 800, letterSpacing: -0.02 },
} as const;

/** Steps whose utility sets the weight too (see `text`). */
export const weightedText = [
  "display",
  "headline",
  "lead",
  "plateXl",
] as const satisfies readonly (keyof typeof text)[];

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
  /** Content padding below the `stack` breakpoint. */
  contentPaddingYCompact: 20,
  contentPaddingXCompact: 16,
  /** Width of a door plate in a list. */
  plateWidth: 82,
  /** Height of buttons and fields with a mouse. */
  control: 40,
  floorSwitch: 48,
  minTouchTarget: 44,
  /** Readable measure for text blocks. */
  measure: 680,
  /** Widest content column. */
  content: 1120,
} as const;

/**
 * Breakpoints in px: below `stack` the sidebar moves to the top, below `phone` is a phone.
 * `lg` (the `lg:` variant) is where the role home switches to its 12-column grid.
 */
export const breakpoint = { stack: 900, phone: 480, lg: 1024 } as const;

export const focus = { width: 2, offset: 2, color: color.signal } as const;

/**
 * Durations in ms and easing curves (docs/plans/FRONTEND.md, section 2).
 * Motion answers an action or shows "where": exits are faster than entries,
 * only `transform`, `opacity`, colour and `stroke-dashoffset` animate.
 */
export const motion = {
  /** Press feedback, `scale(0.97)`. */
  press: 120,
  /** Colour change, hover. */
  state: 180,
  /** A panel, menu or toast appears. */
  enter: 240,
  /** It leaves: faster than it came. */
  exit: 160,
  /** Screen change (View Transitions). */
  route: 200,
  /** Route drawn on the floor plan (landing only). */
  draw: 1200,
  /** Delay between list items, and the most items that get one. */
  stagger: 40,
  staggerMax: 6,
  /** Largest travel of an element revealed on scroll, px. */
  revealShift: 12,
  /** The only motion left under `prefers-reduced-motion`: a short fade. */
  reducedFade: 120,
  /** One turn of the loading spinner. */
  spin: 700,
  /** One cycle of the skeleton pulse. */
  pulse: 1400,
  /** A number counting up from 0 to its value (role home). */
  count: 900,
  /** One way of the slow ambient drift of a hero gradient. */
  drift: 16000,
  /** Everything that appears. */
  easeOut: "cubic-bezier(0.23, 1, 0.32, 1)",
  /** Movement across the screen. */
  easeInOut: "cubic-bezier(0.65, 0, 0.35, 1)",
  /** @deprecated Use `press`. */
  fast: 120,
  /** @deprecated Use `state`. */
  base: 180,
} as const;

export type MotionDuration = "press" | "state" | "enter" | "exit" | "route" | "draw" | "count";
export const motionDurations: readonly MotionDuration[] = [
  "press",
  "state",
  "enter",
  "exit",
  "route",
  "draw",
  "count",
];

const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

const colorVariables = (palette: Palette) =>
  Object.fromEntries(
    Object.entries(palette).map(([name, value]) => [`--nova-color-${kebab(name)}`, value]),
  );

/**
 * Tokens as CSS custom properties, for example `--nova-color-signal-tint`.
 * Colours come from the requested theme; the other tokens are theme-free.
 * The web app writes them to `:root`; mobile reads the objects directly.
 */
export function cssVariables(theme: Theme = "light"): Record<string, string> {
  const vars: Record<string, string> = colorVariables(palettes[theme]);
  for (const [name, value] of Object.entries(radius)) vars[`--nova-radius-${name}`] = `${value}px`;
  for (const value of space) vars[`--nova-space-${value}`] = `${value}px`;
  vars["--nova-font-family"] = font.family;
  return { ...vars, ...motionVariables() };
}

/** Motion tokens as CSS custom properties: `--nova-dur-enter: 240ms`, `--nova-ease-out`. */
export function motionVariables(): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const name of motionDurations) vars[`--nova-dur-${name}`] = `${motion[name]}ms`;
  vars["--nova-stagger"] = `${motion.stagger}ms`;
  vars["--nova-reveal-shift"] = `${motion.revealShift}px`;
  vars["--nova-ease-out"] = motion.easeOut;
  vars["--nova-ease-in-out"] = motion.easeInOut;
  return vars;
}

const block = (selector: string, vars: Record<string, string>, indent = "") => {
  const lines = Object.entries(vars).map(([name, value]) => `${indent}  ${name}: ${value};`);
  return `${indent}${selector} {\n${lines.join("\n")}\n${indent}}\n`;
};

/** The light variables as a ready `:root { ... }` block. */
export function cssText(selector = ":root"): string {
  return block(selector, cssVariables("light"));
}

/**
 * Stylesheet for the web app: theme variables plus a Tailwind CSS v4
 * `@theme` block, so utilities like `bg-paper`, `rounded-md`, `p-16` and
 * `text-body` resolve to these tokens and nothing else.
 *
 * Theme selection: `data-theme="dark"` or `"light"` on any element switches
 * the subtree; without an explicit choice the system setting decides.
 */
export function webStylesheet(): string {
  const px = (value: number) => `${value}px`;
  const theme: string[] = [];
  const add = (name: string, value: string | number) => theme.push(`  --${name}: ${value};`);

  add("color-*", "initial");
  for (const name of Object.keys(lightColor)) {
    add(`color-${kebab(name)}`, `var(--nova-color-${kebab(name)})`);
  }
  add("color-transparent", "transparent");
  add("color-current", "currentColor");

  add("font-*", "initial");
  add("font-sans", font.family);

  add("text-*", "initial");
  const weighted = new Set<string>(weightedText);
  for (const [name, value] of Object.entries(text)) {
    const size =
      "fluid" in value
        ? `clamp(${px(value.min)}, ${value.fluid}, ${px(value.size)})`
        : px(value.size);
    add(`text-${kebab(name)}`, size);
    add(`text-${kebab(name)}--line-height`, String(value.lineHeight));
    if ("letterSpacing" in value)
      add(`text-${kebab(name)}--letter-spacing`, `${value.letterSpacing}em`);
    if (weighted.has(name)) add(`text-${kebab(name)}--font-weight`, String(value.weight));
  }

  add("radius-*", "initial");
  for (const [name, value] of Object.entries(radius)) add(`radius-${name}`, px(value));
  add("radius-full", "9999px");

  add("spacing-*", "initial");
  add("spacing-0", "0px");
  for (const value of space) add(`spacing-${value}`, px(value));
  add("spacing-sidebar", px(layout.sidebarWidth));
  add("spacing-plate", px(layout.plateWidth));
  add("spacing-control", px(layout.control));
  add("spacing-tap", px(layout.minTouchTarget));
  add("spacing-floor", px(layout.floorSwitch));
  add("spacing-content-y", px(layout.contentPaddingY));
  add("spacing-content-x", px(layout.contentPaddingX));
  add("spacing-content-y-compact", px(layout.contentPaddingYCompact));
  add("spacing-content-x-compact", px(layout.contentPaddingXCompact));

  add("container-*", "initial");
  add("container-measure", px(layout.measure));
  add("container-content", px(layout.content));

  add("breakpoint-*", "initial");
  add("breakpoint-phone", px(breakpoint.phone));
  add("breakpoint-stack", px(breakpoint.stack));
  add("breakpoint-lg", px(breakpoint.lg));

  add("ease-*", "initial");
  add("ease-out", motion.easeOut);
  add("ease-in-out", motion.easeInOut);
  add("default-transition-duration", `${motion.state}ms`);
  add("default-transition-timing-function", motion.easeOut);

  add("color-on-grad", "var(--on-grad)");
  add("color-on-grad-sub", "var(--on-grad-sub)");
  add("shadow-glow", "0 8px 24px -6px var(--glow-signal)");

  add("animate-*", "initial");
  add("animate-spin", `nova-spin ${motion.spin}ms linear infinite`);
  add("animate-pulse", `nova-pulse ${motion.pulse}ms ease-in-out infinite`);
  theme.push("  @keyframes nova-spin {\n    to {\n      transform: rotate(1turn);\n    }\n  }");
  theme.push("  @keyframes nova-pulse {\n    50% {\n      opacity: 0.55;\n    }\n  }");

  const dark = { ...colorVariables(colorDark), ...gradientVariables("dark") };
  const utilities = [
    "/* Gradient backgrounds: the hero is larger than its box so the drift has room to move. */",
    "@utility bg-grad-hero {\n  background-image: var(--grad-hero);\n  background-size: 170% 170%;\n  background-position: 0% 50%;\n}",
    "@utility bg-grad-tile {\n  background-image: var(--grad-tile);\n}",
    "@utility bg-grad-accent {\n  background-image: var(--grad-accent);\n}",
    `/*
 * Slow ambient drift. The gradient is copied onto a ::before layer as wide as the
 * \`bg-grad-hero\` image (170 %) that slides on \`translate\`, so the compositor moves it
 * and nothing is repainted while the page idles. The layer is exactly as tall as the
 * element and starts at its top (the image's extra height sits in \`background-size\`):
 * a block that grows when its data arrives does not move the layer, so the browser
 * counts no layout shift for it. An \`animation-delay\` set on the element passes down
 * to the layer. Reduced motion: still.
 */
@utility animate-grad-drift {
  position: relative;
  isolation: isolate;
  overflow: hidden;

  &::before {
    content: "";
    position: absolute;
    z-index: -1;
    top: 0;
    left: 0;
    width: 170%;
    height: 100%;
    background-image: inherit;
    background-size: 100% 170%;
    background-position: 0 50%;
    pointer-events: none;
    animation: nova-grad-drift ${motion.drift}ms ease-in-out infinite alternate;
    animation-delay: inherit;
  }

  @media (prefers-reduced-motion: reduce) {
    &::before {
      animation: none;
    }
  }
}`,
    "@keyframes nova-grad-drift {\n  from {\n    translate: 0 0;\n  }\n  to {\n    translate: -41.1765% 0;\n  }\n}",
  ];
  return [
    "/* Generated by @nova/ui-tokens (pnpm --filter @nova/ui-tokens gen). Do not edit. */",
    "",
    block(":root", motionVariables()),
    block(':root,\n[data-theme="light"]', {
      ...colorVariables(color),
      ...gradientVariables("light"),
      "color-scheme": "light",
    }),
    block('[data-theme="dark"]', { ...dark, "color-scheme": "dark" }),
    "@media (prefers-color-scheme: dark) {",
    block(':root:not([data-theme="light"])', { ...dark, "color-scheme": "dark" }, "  ").trimEnd(),
    "}",
    "",
    // After the themes: on `<html>` a look has to win over the theme's own values.
    ...SKINS.flatMap((skin) => {
      const on = `[data-skin="${skin}"]`;
      const system = ':root:not([data-theme="light"])';
      const dark = skinVariables(skins[skin].dark);
      return [
        block(on, skinVariables(skins[skin].light)),
        block(`[data-theme="dark"]${on},\n[data-theme="dark"] ${on}`, dark),
        "@media (prefers-color-scheme: dark) {",
        block(`${system}${on},\n  ${system} ${on}`, dark, "  ").trimEnd(),
        "}",
        "",
      ];
    }),
    "@theme inline {",
    ...theme,
    "}",
    "",
    ...utilities.flatMap((chunk) => [chunk, ""]),
  ].join("\n");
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
