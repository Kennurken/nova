import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Reveal } from "./Reveal";

type Callback = (entries: Partial<IntersectionObserverEntry>[]) => void;

const observers: { callback: Callback; observed: Set<Element> }[] = [];

vi.stubGlobal(
  "IntersectionObserver",
  class {
    observed = new Set<Element>();
    constructor(public callback: Callback) {
      observers.push(this);
    }
    observe(element: Element) {
      this.observed.add(element);
    }
    unobserve(element: Element) {
      this.observed.delete(element);
    }
    disconnect() {
      this.observed.clear();
    }
  },
);

describe("Reveal", () => {
  it("shares one observer and reveals each element once", () => {
    render(
      <>
        <Reveal>first</Reveal>
        <Reveal index={2}>second</Reveal>
      </>,
    );
    expect(observers).toHaveLength(1);
    const io = observers[0];
    if (!io) throw new Error("no observer");
    const first = screen.getByText("first");
    const second = screen.getByText("second");
    expect(io.observed.size).toBe(2);
    expect(first.hasAttribute("data-revealed")).toBe(false);
    expect(second.style.transitionDelay).toBe("80ms");

    act(() => io.callback([{ target: first, isIntersecting: true }]));
    expect(first.hasAttribute("data-revealed")).toBe(true);
    expect(io.observed.has(first)).toBe(false);
    expect(second.hasAttribute("data-revealed")).toBe(false);
  });

  it("keeps the revealed mark across re-renders", () => {
    const { rerender } = render(<Reveal className="a">text</Reveal>);
    const element = screen.getByText("text");
    act(() => observers[0]?.callback([{ target: element, isIntersecting: true }]));
    rerender(<Reveal className="b">text</Reveal>);
    expect(element.hasAttribute("data-revealed")).toBe(true);
    expect(element.className).toContain("nova-reveal");
  });
});
