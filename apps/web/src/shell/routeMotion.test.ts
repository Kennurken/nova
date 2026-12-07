import { afterEach, describe, expect, it, vi } from "vitest";
import { isCabinetPath, routeTransitionTypes } from "./routeMotion";

const change = (from: string | undefined, to: string, pathChanged = true) => ({
  ...(from === undefined ? {} : { fromLocation: { pathname: from } }),
  toLocation: { pathname: to },
  pathChanged,
});

function mockReducedMotion(reduce: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: reduce && query.includes("reduce"),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("isCabinetPath", () => {
  it("treats the site and sign-in as outside the cabinet", () => {
    expect(isCabinetPath("/welcome")).toBe(false);
    expect(isCabinetPath("/sign-in")).toBe(false);
    expect(isCabinetPath("/")).toBe(true);
    expect(isCabinetPath("/grades")).toBe(true);
    expect(isCabinetPath("/welcomed")).toBe(true);
  });
});

describe("routeTransitionTypes", () => {
  it("animates a move between two cabinet screens", () => {
    mockReducedMotion(false);
    expect(routeTransitionTypes(change("/grades", "/map"))).toEqual(["route"]);
  });

  it("skips the first load, same-path changes and the public pages", () => {
    mockReducedMotion(false);
    expect(routeTransitionTypes(change(undefined, "/grades"))).toBe(false);
    expect(routeTransitionTypes(change("/map", "/map", false))).toBe(false);
    expect(routeTransitionTypes(change("/sign-in", "/"))).toBe(false);
    expect(routeTransitionTypes(change("/grades", "/welcome"))).toBe(false);
  });

  it("never animates under reduced motion", () => {
    mockReducedMotion(true);
    expect(routeTransitionTypes(change("/grades", "/map"))).toBe(false);
  });
});
