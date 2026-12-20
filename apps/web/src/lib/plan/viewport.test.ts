import { describe, expect, it } from "vitest";
import { PlanViewport, project, rubberband, type Matrix } from "./viewport";

function setup() {
  let last: Matrix = { x: 0, y: 0, k: 1 };
  const viewport = new PlanViewport({ apply: (m) => (last = m), reduced: () => true });
  viewport.setSize(1000, 500);
  viewport.setContent({ x: 0, y: 0, w: 400, h: 200 });
  return { viewport, matrix: () => last };
}

describe("PlanViewport", () => {
  it("fits the whole floor into the panel, centred", () => {
    const { viewport, matrix } = setup();
    // (1000 - 48) / 400 = 2.38 and (500 - 48) / 200 = 2.26: height decides.
    expect(viewport.view.k).toBeCloseTo(2.26);
    expect(viewport.zoom).toBeCloseTo(1);
    const m = matrix();
    expect(m.x + 200 * m.k).toBeCloseTo(500);
    expect(m.y + 100 * m.k).toBeCloseTo(250);
  });

  it("zooms about the pointer: the plan point under it stays put", () => {
    const { viewport } = setup();
    const before = viewport.toPlan(300, 200);
    viewport.zoomBy(2, 300, 200, false);
    const after = viewport.toPlan(300, 200);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    expect(viewport.zoom).toBeCloseTo(2);
  });

  it("keeps scale and position within limits", () => {
    const { viewport } = setup();
    viewport.zoomBy(1000, 500, 250, false);
    expect(viewport.view.k).toBe(viewport.maxScale);
    viewport.zoomBy(0.0001, 500, 250, false);
    expect(viewport.view.k).toBe(viewport.minScale);
    viewport.fit(false);
    viewport.panBy(5000, 5000);
    // Pushed far right and down, 120 px of the plan's near corner are still in the panel.
    const m = viewport.toMatrix();
    expect(m.x).toBeCloseTo(1000 - 120);
    expect(m.y).toBeCloseTo(500 - 120);
  });

  it("with freePan, nothing holds the plan near the panel at any distance", () => {
    const viewport = new PlanViewport({ reduced: () => true, freePan: true });
    viewport.setSize(1000, 500);
    viewport.setContent({ x: 0, y: 0, w: 400, h: 200 });
    viewport.fit(false);
    const before = viewport.toMatrix();
    viewport.panBy(-50_000, 80_000);
    const m = viewport.toMatrix();
    // Moved by the full delta: no clamp pulled it back toward the content.
    expect(m.x).toBeCloseTo(before.x - 50_000);
    expect(m.y).toBeCloseTo(before.y + 80_000);
  });

  it("with freePan, zooms out much further than the viewer: flying across open ground", () => {
    const plain = new PlanViewport({ reduced: () => true });
    plain.setSize(1000, 500);
    plain.setContent({ x: 0, y: 0, w: 400, h: 200 });
    const free = new PlanViewport({ reduced: () => true, freePan: true });
    free.setSize(1000, 500);
    free.setContent({ x: 0, y: 0, w: 400, h: 200 });
    expect(free.minScale).toBeLessThan(plain.minScale);
    expect(free.minScale).toBeCloseTo(free.fitScale * 0.05);
  });

  it("moves a plan that fits whole: nothing pulls it back to the middle", () => {
    const { viewport } = setup();
    viewport.panBy(150, -90);
    const m = viewport.toMatrix();
    expect(m.x + 200 * m.k).toBeCloseTo(500 + 150);
    expect(m.y + 100 * m.k).toBeCloseTo(250 - 90);
  });

  it("pans with a plain wheel, and gives the wheel to the page at the edge", () => {
    const viewport = new PlanViewport({ reduced: () => true, wheel: "pan" });
    viewport.setSize(1000, 500);
    viewport.setContent({ x: 0, y: 0, w: 400, h: 200 });
    const element = document.createElement("div");
    const detach = viewport.attach(element);
    const wheel = (init: WheelEventInit) => {
      const event = new WheelEvent("wheel", { cancelable: true, ...init });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const before = viewport.view;
    expect(wheel({ deltaX: 12, deltaY: 8 })).toBe(true);
    expect(viewport.view.cx).toBeCloseTo(before.cx + 12 / before.k);
    expect(viewport.view.cy).toBeCloseTo(before.cy + 8 / before.k);
    expect(viewport.view.k).toBe(before.k);
    expect(wheel({ deltaY: 100 })).toBe(true);
    viewport.panBy(0, -5000);
    expect(wheel({ deltaY: 100 })).toBe(false);
    expect(wheel({ deltaY: -100 })).toBe(true);
    detach();
  });

  it("brings a room to the middle, even one at the plan's edge", () => {
    const { viewport } = setup();
    viewport.centerOn({ x: 300, y: 20, w: 90, h: 70 }, false);
    const m = viewport.toMatrix();
    const k = viewport.view.k;
    expect(k).toBeGreaterThan(viewport.fitScale);
    expect(m.x + 345 * k).toBeCloseTo(500);
    expect(m.y + 55 * k).toBeCloseTo(250);
  });

  it("projects a flick and resists past an edge", () => {
    expect(project(1)).toBeCloseTo(499);
    expect(project(-0.5)).toBeCloseTo(-249.5);
    expect(rubberband(100, 500)).toBeLessThan(100);
    expect(rubberband(200, 500)).toBeGreaterThan(rubberband(100, 500));
    expect(rubberband(-100, 500)).toBeCloseTo(-rubberband(100, 500));
  });

  it("opens a long floor on a phone bigger than 'whole floor', and fit still shows all of it", () => {
    const viewport = new PlanViewport({ reduced: () => true });
    viewport.setSize(328, 480);
    viewport.setContent({ x: 0, y: 0, w: 460, h: 190 });
    expect(viewport.zoom).toBeGreaterThan(1.5);
    viewport.fit(false);
    expect(viewport.zoom).toBeCloseTo(1);
  });

  it("lifts a room out from under a sheet covering the panel's bottom", () => {
    const viewport = new PlanViewport({ reduced: () => true });
    viewport.setSize(328, 480);
    viewport.setContent({ x: 0, y: 0, w: 460, h: 190 });
    const room = { x: 40, y: 120, w: 95, h: 70 };
    viewport.setBottomInset(300);
    viewport.centerOn(room, false);
    expect(viewport.shows(room)).toBe(true);
  });
});
