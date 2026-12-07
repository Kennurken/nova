import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  color,
  colorDark,
  contrastRatio,
  cssText,
  cssVariables,
  layout,
  palettes,
  space,
  THEMES,
  webStylesheet,
  type ColorToken,
} from "./index.js";

// Pairs used for normal-size text must pass WCAG AA (4.5:1) in every theme.
const textPairs: readonly (readonly [ColorToken, ColorToken])[] = [
  ["ink", "paper"],
  ["ink", "surface"],
  ["sub", "paper"],
  ["sub", "surface"],
  ["sub", "muted"],
  ["signal", "paper"],
  ["signal", "surface"],
  ["signal", "signalTint"],
  ["onSignal", "signal"],
  ["onSignal", "signalHover"],
  ["onRail", "rail"],
  ["onRail", "railRaised"],
  ["onRailSub", "rail"],
  ["onPlate", "plate"],
  ["plateSub", "plate"],
  ["onSignal", "signal"],
  ["freeText", "paper"],
  ["freeText", "surface"],
  ["soonText", "paper"],
  ["soonText", "surface"],
  ["busy", "paper"],
  ["busy", "surface"],
];

// Non-text contrast (WCAG 1.4.11): fills, control borders and the focus ring need 3:1.
// Inside the sidebar the focus ring uses `onRail`, covered by the text pairs above.
const nonTextPairs: readonly (readonly [ColorToken, ColorToken])[] = [
  ["free", "paper"],
  ["free", "surface"],
  ["soon", "paper"],
  ["soon", "surface"],
  ["busy", "surface"],
  ["field", "surface"],
  ["signal", "paper"],
  ["signal", "surface"],
  ["railField", "rail"],
  ["railField", "railRaised"],
  ["planWall", "planCorridor"],
];

// Tokens with no contrast requirement: dividers, hover tints and fills that sit next to
// a tested border or label. Every other token must appear in a pair above.
const decorative: readonly ColorToken[] = [
  "line",
  "lineStrong",
  "railLine",
  "railHover",
  "railRaised",
  "signalRing",
  "muted",
];

describe("pair coverage", () => {
  it("puts every colour token in a tested pair or the decorative list", () => {
    const covered = new Set<ColorToken>([...textPairs, ...nonTextPairs].flat());
    const untested = (Object.keys(color) as ColorToken[]).filter(
      (token) => !covered.has(token) && !decorative.includes(token),
    );
    expect(untested).toEqual([]);
  });
});

describe.each(THEMES)("%s palette", (theme) => {
  const palette = palettes[theme];

  it("defines the same keys as the light palette", () => {
    expect(Object.keys(palette).sort()).toEqual(Object.keys(color).sort());
  });

  it.each(Object.entries(palette))("%s is a #RRGGBB value", (_name, value) => {
    expect(value).toMatch(/^#[0-9A-F]{6}$/);
  });

  it.each(textPairs)("%s on %s passes AA for text", (foreground, background) => {
    expect(contrastRatio(palette[foreground], palette[background])).toBeGreaterThanOrEqual(4.5);
  });

  it.each(nonTextPairs)("%s on %s passes 3:1", (foreground, background) => {
    expect(contrastRatio(palette[foreground], palette[background])).toBeGreaterThanOrEqual(3);
  });
});

describe("recorded ratios", () => {
  it("matches the light ratios in the design doc", () => {
    expect(contrastRatio(color.ink, color.paper)).toBeCloseTo(15.2, 0);
    expect(contrastRatio(color.signal, color.paper)).toBeCloseTo(5.5, 0);
  });

  it("matches the dark ratios in the design doc", () => {
    expect(contrastRatio(colorDark.ink, colorDark.paper)).toBeCloseTo(14.8, 0);
    expect(contrastRatio(colorDark.signal, colorDark.paper)).toBeCloseTo(7.2, 0);
  });
});

describe("layout tokens", () => {
  it("keeps tap targets at 44 px or more", () => {
    expect(layout.floorSwitch).toBeGreaterThanOrEqual(layout.minTouchTarget);
  });

  it("keeps the spacing scale ascending", () => {
    expect([...space]).toEqual([...space].sort((a, b) => a - b));
  });
});

describe("css output", () => {
  it("names variables in kebab case with units", () => {
    const vars = cssVariables();
    expect(vars["--nova-color-signal-tint"]).toBe("#EEF3FD");
    expect(vars["--nova-radius-md"]).toBe("8px");
    expect(vars["--nova-space-48"]).toBe("48px");
    expect(cssVariables("dark")["--nova-color-paper"]).toBe(colorDark.paper);
  });

  it("renders a :root block", () => {
    const css = cssText();
    expect(css.startsWith(":root {\n")).toBe(true);
    expect(css).toContain("  --nova-color-ink: #17212B;");
  });

  it("renders both themes and a Tailwind theme without default palettes", () => {
    const css = webStylesheet();
    expect(css).toContain('[data-theme="dark"] {');
    expect(css).toContain("@media (prefers-color-scheme: dark)");
    expect(css).toContain("--color-*: initial;");
    expect(css).toContain("--spacing-*: initial;");
    expect(css).toContain("--color-signal: var(--nova-color-signal);");
    expect(css).toContain("--breakpoint-stack: 900px;");
  });

  it("keeps css/tokens.css in sync with the source (run `pnpm gen`)", async () => {
    const { formatStylesheet } = await import("../scripts/format.mjs");
    const file = readFileSync(new URL("../css/tokens.css", import.meta.url), "utf8");
    expect(file).toBe(await formatStylesheet());
  });
});
