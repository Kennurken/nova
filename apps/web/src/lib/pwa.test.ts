import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Install-on-phone files (DF18): everything index.html and the manifest point at exists. */
describe("installable web app", () => {
  it("has every iPhone launch screen the index.html list asks for", () => {
    const html = readFileSync("index.html", "utf8");
    const screens = [...html.matchAll(/\[(\d+), (\d+), (\d)\]/g)].map((m) =>
      m.slice(1).map(Number),
    );
    expect(screens.length).toBeGreaterThan(5);
    for (const [w = 0, h = 0, dpr = 0] of screens) {
      for (const theme of ["light", "dark"]) {
        expect(existsSync(`public/pwa/splash-${w * dpr}x${h * dpr}-${theme}.png`)).toBe(true);
      }
    }
  });

  it("has the manifest icons and a standalone window", () => {
    const manifest = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8")) as {
      display: string;
      icons: { src: string; purpose: string }[];
    };
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.some((icon) => icon.purpose === "maskable")).toBe(true);
    for (const icon of manifest.icons) expect(existsSync(`public${icon.src}`)).toBe(true);
    expect(existsSync("public/pwa/apple-touch-icon.png")).toBe(true);
  });
});
