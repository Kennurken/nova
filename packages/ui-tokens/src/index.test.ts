import { describe, expect, it } from "vitest";
import { color, contrastRatio, cssText, cssVariables, layout, space } from "./index.js";

describe("colour tokens", () => {
  it.each(Object.entries(color))("%s is a #RRGGBB value", (_name, value) => {
    expect(value).toMatch(/^#[0-9A-F]{6}$/);
  });

  // Pairs used for normal-size text must pass WCAG AA (4.5:1).
  it.each([
    ["ink", "paper"],
    ["sub", "paper"],
    ["sub", "surface"],
    ["signal", "paper"],
    ["signal", "signalTint"],
    ["surface", "signal"],
    ["onInk", "ink"],
    ["onInkSub", "ink"],
    ["freeText", "paper"],
    ["soonText", "paper"],
    ["busy", "paper"],
  ] as const)("%s on %s passes AA for text", (foreground, background) => {
    expect(contrastRatio(color[foreground], color[background])).toBeGreaterThanOrEqual(4.5);
  });

  // Fill colours only need 3:1 against the page (non-text contrast).
  it.each(["free", "soon"] as const)("%s passes 3:1 as a fill on paper", (name) => {
    expect(contrastRatio(color[name], color.paper)).toBeGreaterThanOrEqual(3);
  });

  it("matches the ratios recorded in the design doc", () => {
    expect(contrastRatio(color.ink, color.paper)).toBeCloseTo(15.2, 0);
    expect(contrastRatio(color.signal, color.paper)).toBeCloseTo(5.5, 0);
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
    expect(vars["--zofu-color-signal-tint"]).toBe("#EEF3FD");
    expect(vars["--zofu-radius-md"]).toBe("8px");
    expect(vars["--zofu-space-48"]).toBe("48px");
  });

  it("renders a :root block", () => {
    const css = cssText();
    expect(css.startsWith(":root {\n")).toBe(true);
    expect(css).toContain("  --zofu-color-ink: #17212B;");
  });
});
