import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { CountUp } from "./CountUp";
import { resetHomeEntrance } from "./entrance";

vi.mock("../../lib/useAuth", () => ({
  useAuth: () => ({ status: "signed-in", me: { session_id: "s1" } }),
}));

function reduceMotion(on: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: on && query.includes("reduce"),
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

describe("CountUp", () => {
  beforeEach(() => resetHomeEntrance());
  afterEach(() => {
    vi.unstubAllGlobals();
    // @ts-expect-error jsdom has no matchMedia; remove the stub again.
    delete window.matchMedia;
  });

  it("shows the final value at once under reduced motion", () => {
    reduceMotion(true);
    const { container } = renderWithProviders(<CountUp value={128} format={(n) => `${n} st.`} />);
    expect(container.querySelector("[aria-hidden]")?.textContent).toBe("128 st.");
    expect(screen.getByText("128 st.", { selector: ".sr-only" })).toBeTruthy();
  });

  it("keeps the final number for screen readers while it counts", () => {
    reduceMotion(false);
    let frame: FrameRequestCallback | undefined;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => ((frame = cb), 1));
    vi.stubGlobal("cancelAnimationFrame", () => {});
    const { container } = renderWithProviders(
      <CountUp value={100} format={(n) => String(Math.round(n))} />,
    );
    expect(screen.getByText("100", { selector: ".sr-only" })).toBeTruthy();
    expect(container.querySelector("[aria-hidden]")?.textContent).toBe("0");
    frame?.(performance.now() + 5000);
    expect(container.querySelector("[aria-hidden]")?.textContent).toBe("100");
  });

  it("shows the final value at once when the entrance is already played", () => {
    reduceMotion(false);
    const first = renderWithProviders(<CountUp value={7} />);
    first.unmount();
    const { container } = renderWithProviders(<CountUp value={7} />);
    expect(container.querySelector("[aria-hidden]")?.textContent).toBe("7");
  });
});
