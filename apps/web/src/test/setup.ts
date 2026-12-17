import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// jsdom reports an English browser; tests read like a Russian-speaking user.
Object.defineProperty(navigator, "languages", { value: ["ru-RU"], configurable: true });

// jsdom has no canvas; components must do without a context, as in a browser that refuses one.
HTMLCanvasElement.prototype.getContext = () => null;

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.lang = "ru";
});
