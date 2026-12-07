import { motion } from "@nova/ui-tokens";
import { afterEach, describe, expect, it, vi } from "vitest";
import { animate, prefersReducedMotion, staggerDelay, withViewTransition } from "./motion";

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

function fakeElement() {
  const calls: [Keyframe[], KeyframeAnimationOptions][] = [];
  const element = {
    animate: (frames: Keyframe[], options: KeyframeAnimationOptions) => {
      calls.push([frames, options]);
      return {} as Animation;
    },
  } as unknown as Element;
  return { element, calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("staggerDelay", () => {
  it("steps by the token and stops after six items", () => {
    expect(staggerDelay(0)).toBe(0);
    expect(staggerDelay(1)).toBe(motion.stagger);
    expect(staggerDelay(5)).toBe(5 * motion.stagger);
    expect(staggerDelay(40)).toBe(staggerDelay(5));
    expect(staggerDelay(-3)).toBe(0);
  });
});

describe("animate", () => {
  it("uses token durations and the Nova curve", () => {
    mockReducedMotion(false);
    const { element, calls } = fakeElement();
    animate(element, [{ opacity: 0 }, { opacity: 1 }], { duration: "exit", delay: 40 });
    expect(calls[0]?.[1]).toMatchObject({
      duration: motion.exit,
      easing: motion.easeOut,
      delay: 40,
      fill: "backwards",
    });
  });

  it("keeps only a short fade under reduced motion", () => {
    mockReducedMotion(true);
    expect(prefersReducedMotion()).toBe(true);
    const { element, calls } = fakeElement();
    animate(
      element,
      [
        { opacity: 0, transform: "translateY(8px)" },
        { opacity: 1, transform: "none" },
      ],
      { delay: 200 },
    );
    expect(calls[0]?.[0]).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(calls[0]?.[1]).toMatchObject({ duration: motion.reducedFade });
    expect(calls[0]?.[1]).not.toHaveProperty("delay");
  });

  it("skips pure movement under reduced motion", () => {
    mockReducedMotion(true);
    const { element, calls } = fakeElement();
    expect(animate(element, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }])).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("returns null without WAAPI", () => {
    mockReducedMotion(false);
    expect(animate({} as Element, [{ opacity: 0 }, { opacity: 1 }])).toBeNull();
  });
});

describe("withViewTransition", () => {
  it("runs the update directly when the API is missing", async () => {
    mockReducedMotion(false);
    const update = vi.fn();
    await withViewTransition(update);
    expect(update).toHaveBeenCalledOnce();
  });

  it("goes through startViewTransition when it exists", async () => {
    mockReducedMotion(false);
    const update = vi.fn();
    const start = vi.fn((callback: () => void) => {
      callback();
      return { updateCallbackDone: Promise.resolve() };
    });
    Object.assign(document, { startViewTransition: start });
    try {
      await withViewTransition(update);
      expect(start).toHaveBeenCalledOnce();
      expect(update).toHaveBeenCalledOnce();
    } finally {
      Reflect.deleteProperty(document, "startViewTransition");
    }
  });

  it("skips the transition under reduced motion", async () => {
    mockReducedMotion(true);
    const start = vi.fn();
    Object.assign(document, { startViewTransition: start });
    try {
      await withViewTransition(vi.fn());
      expect(start).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(document, "startViewTransition");
    }
  });
});
