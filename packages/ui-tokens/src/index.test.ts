import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  color,
  colorDark,
  contrastRatio,
  cssText,
  cssVariables,
  gradients,
  gradientVariables,
  layout,
  motion,
  motionDurations,
  palettes,
  SKINS,
  skins,
  space,
  text,
  THEMES,
  webStylesheet,
  weightedText,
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
  // The place number is engraved on the medal.
  ["silverEdge", "silver"],
  ["bronzeEdge", "bronze"],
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
  ["goldEdge", "gold"],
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

describe.each(THEMES)("%s gradients", (theme) => {
  const { stops, onGrad, onGradSub, accent } = gradients[theme];
  const stopEntries = Object.entries(stops);

  it.each(stopEntries)("onGrad on the %s stop passes AA for text", (_name, stop) => {
    expect(contrastRatio(onGrad, stop)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(stopEntries)("onGradSub on the %s stop passes AA for text", (_name, stop) => {
    expect(contrastRatio(onGradSub, stop)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the accent bar visible against the surface (3:1)", () => {
    const surface = palettes[theme].surface;
    expect(contrastRatio(accent.from, surface)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(accent.to, surface)).toBeGreaterThanOrEqual(3);
  });

  it("exposes the seven gradient variables", () => {
    expect(Object.keys(gradientVariables(theme)).sort()).toEqual(
      [
        "--grad-accent",
        "--grad-hero",
        "--grad-quiet",
        "--grad-tile",
        "--glow-signal",
        "--on-grad",
        "--on-grad-sub",
      ].sort(),
    );
  });
});

// A medal or a frame is a bright fill inside a dark edge: at least one shows on any page.
describe.each(THEMES)("%s metals", (theme) => {
  const palette = palettes[theme];
  it.each(["gold", "silver", "bronze"] as const)("%s stands out on the page", (metal) => {
    for (const page of [palette.paper, palette.surface]) {
      const best = Math.max(
        contrastRatio(palette[metal], page),
        contrastRatio(palette[`${metal}Edge`], page),
      );
      expect(best).toBeGreaterThanOrEqual(3);
    }
  });
});

// A look from the shop replaces the accent and the sidebar: every pair must still hold.
describe.each(SKINS.flatMap((skin) => THEMES.map((theme) => [skin, theme] as const)))(
  "%s look, %s theme",
  (skin, theme) => {
    const look = skins[skin][theme];
    const palette = { ...palettes[theme], ...look.color };

    it("keeps every text pair at 4.5:1 and every non-text pair at 3:1", () => {
      const weak = [
        ...textPairs.map((pair) => [...pair, 4.5] as const),
        ...nonTextPairs.map((pair) => [...pair, 3] as const),
      ].filter(([front, back, least]) => contrastRatio(palette[front], palette[back]) < least);
      expect(weak).toEqual([]);
    });

    it("keeps text readable on its gradient and the accent bar visible", () => {
      const { stops, onGrad, onGradSub, accent } = look.gradients;
      for (const stop of Object.values(stops)) {
        expect(contrastRatio(onGrad, stop)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(onGradSub, stop)).toBeGreaterThanOrEqual(4.5);
      }
      for (const end of [accent.from, accent.to])
        expect(contrastRatio(end, palette.surface)).toBeGreaterThanOrEqual(3);
    });

    it("is in the stylesheet for a page and for a part of it", () => {
      const css = webStylesheet();
      expect(css).toContain(`[data-skin="${skin}"] {`);
      expect(css).toContain(`[data-theme="dark"] [data-skin="${skin}"]`);
    });
  },
);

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

describe("type scale", () => {
  it("keeps fluid steps between their minimum and maximum", () => {
    for (const step of [text.display, text.headline]) {
      expect(step.min).toBeLessThan(step.size);
      expect(step.fluid).toMatch(/^\d+(\.\d+)?vw$/);
    }
  });

  it("orders the landing steps from hero down to lead", () => {
    expect(text.display.min).toBeGreaterThan(text.headline.min);
    expect(text.headline.min).toBeGreaterThanOrEqual(text.pageTitle.size);
    expect(text.lead.size).toBeGreaterThan(text.body.size);
  });

  it("tightens tracking as the size grows", () => {
    expect(text.display.letterSpacing).toBeLessThan(text.headline.letterSpacing);
    expect(text.headline.letterSpacing).toBeLessThan(text.pageTitle.letterSpacing);
  });
});

describe("motion tokens", () => {
  it("leaves faster than it enters and keeps feedback quick", () => {
    expect(motion.exit).toBeLessThan(motion.enter);
    expect(motion.press).toBeLessThanOrEqual(motion.state);
    expect(motion.route).toBeLessThanOrEqual(motion.enter);
  });

  it("caps a stagger so the last item starts within one entry", () => {
    expect(motion.stagger * (motion.staggerMax - 1)).toBeLessThanOrEqual(motion.enter);
  });

  it("counts a number up in under a second", () => {
    expect(motion.count).toBe(900);
    expect(cssVariables()["--nova-dur-count"]).toBe("900ms");
  });

  it("keeps the reduced-motion fade no longer than press feedback", () => {
    expect(motion.reducedFade).toBeLessThanOrEqual(motion.press);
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
    expect(css).toContain("--breakpoint-lg: 1024px;");
  });

  it("renders fluid steps as clamp() and weights only the landing steps", () => {
    const css = webStylesheet();
    expect(css).toContain("--text-display: clamp(40px, 6vw, 72px);");
    expect(css).toContain("--text-headline: clamp(28px, 3.4vw, 44px);");
    for (const name of ["display", "headline", "lead", "plate-xl"])
      expect(css).toContain(`--text-${name}--font-weight:`);
    expect(weightedText).toHaveLength(4);
    expect(css).not.toContain("--text-micro--font-weight");
  });

  it("renders every motion duration as a CSS variable", () => {
    const vars = cssVariables();
    for (const name of motionDurations)
      expect(vars[`--nova-dur-${name}`]).toBe(`${motion[name]}ms`);
    expect(vars["--nova-ease-in-out"]).toBe(motion.easeInOut);
    expect(webStylesheet()).toContain("--nova-dur-enter: 240ms;");
  });

  it("wires the gradient utilities and variables into Tailwind", () => {
    const css = webStylesheet();
    for (const name of ["bg-grad-hero", "bg-grad-tile", "bg-grad-accent", "animate-grad-drift"])
      expect(css).toContain(`@utility ${name} {`);
    expect(css).toContain("--color-on-grad: var(--on-grad);");
    expect(css).toContain("--color-on-grad-sub: var(--on-grad-sub);");
    expect(css).toContain("--shadow-glow:");
    expect(css).toContain("--grad-hero:");
    expect(css).toContain("prefers-reduced-motion: reduce");
  });

  it("keeps css/tokens.css in sync with the source (run `pnpm gen`)", async () => {
    const { formatStylesheet } = await import("../scripts/format.mjs");
    const file = readFileSync(new URL("../css/tokens.css", import.meta.url), "utf8");
    expect(file).toBe(await formatStylesheet());
  });
});
