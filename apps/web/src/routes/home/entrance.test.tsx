import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetHomeEntrance, useHomeEntrance } from "./entrance";

let sessionId = "s1";
vi.mock("../../lib/useAuth", () => ({
  useAuth: () => ({ status: "signed-in", me: { session_id: sessionId } }),
}));

function reduceMotion(on: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: on && query.includes("reduce"),
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

describe("useHomeEntrance", () => {
  beforeEach(() => {
    sessionId = "s1";
    resetHomeEntrance();
    reduceMotion(false);
  });
  afterEach(() => {
    // @ts-expect-error jsdom has no matchMedia; remove the stub again.
    delete window.matchMedia;
  });

  it("is true on the first home render of a session, then false", () => {
    expect(renderHook(() => useHomeEntrance()).result.current).toBe(true);
    expect(renderHook(() => useHomeEntrance()).result.current).toBe(false);
  });

  it("plays again for a new sign-in or after a reset", () => {
    renderHook(() => useHomeEntrance());
    sessionId = "s2";
    expect(renderHook(() => useHomeEntrance()).result.current).toBe(true);
    resetHomeEntrance();
    expect(renderHook(() => useHomeEntrance()).result.current).toBe(true);
  });

  it("stays true for the whole first render pass, whatever mounts later", () => {
    const first = renderHook(() => useHomeEntrance());
    first.rerender();
    expect(first.result.current).toBe(true);
  });

  it("is false under reduced motion", () => {
    reduceMotion(true);
    expect(renderHook(() => useHomeEntrance()).result.current).toBe(false);
  });
});
