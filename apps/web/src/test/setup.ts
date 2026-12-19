import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// The first load of the demo data takes over a second when every worker is busy: the default
// wait of 1 s failed tests that pass alone. A missing element still fails, only later.
configure({ asyncUtilTimeout: 5_000 });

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
