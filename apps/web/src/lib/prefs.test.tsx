import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../test/render";
import { useLocale } from "./i18n";
import {
  chromeColor,
  LOCALE_KEY,
  readLastJournal,
  readLocale,
  readTheme,
  THEME_KEY,
  writeLastJournal,
} from "./prefs";
import { useTheme } from "./theme";

function Probe() {
  const { theme, setTheme } = useTheme();
  const { locale, setLocale, t } = useLocale();
  return (
    <div>
      <p>theme:{theme}</p>
      <p>locale:{locale}</p>
      <p>{t("action.signIn")}</p>
      <button type="button" onClick={() => setTheme("dark")}>
        dark
      </button>
      <button type="button" onClick={() => setTheme("system")}>
        system
      </button>
      <button type="button" onClick={() => setLocale("kk")}>
        kk
      </button>
    </div>
  );
}

describe("theme", () => {
  it("follows the system until the user picks one", () => {
    renderWithProviders(<Probe />);
    expect(screen.getByText("theme:system")).toBeTruthy();
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
  });

  it("applies and remembers an explicit choice, and forgets it on 'system'", async () => {
    renderWithProviders(<Probe />);
    await userEvent.click(screen.getByRole("button", { name: "dark" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    expect(readTheme()).toBe("dark");

    await userEvent.click(screen.getByRole("button", { name: "system" }));
    expect(document.documentElement.hasAttribute("data-theme")).toBe(false);
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
  });

  it("restores the saved choice on the next visit", () => {
    localStorage.setItem(THEME_KEY, "dark");
    renderWithProviders(<Probe />);
    expect(screen.getByText("theme:dark")).toBeTruthy();
  });

  it("ignores garbage in storage", () => {
    localStorage.setItem(THEME_KEY, "purple");
    expect(readTheme()).toBe("system");
  });
});

describe("language", () => {
  it("switches strings, sets <html lang> and remembers the choice", async () => {
    renderWithProviders(<Probe />);
    expect(screen.getByText("Войти")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "kk" }));
    expect(screen.getByText("Кіру")).toBeTruthy();
    expect(document.documentElement.lang).toBe("kk");
    expect(localStorage.getItem(LOCALE_KEY)).toBe("kk");
  });

  it("restores the saved language and sets lang on first render", () => {
    localStorage.setItem(LOCALE_KEY, "en");
    act(() => {
      renderWithProviders(<Probe />);
    });
    expect(screen.getByText("Sign in")).toBeTruthy();
    expect(document.documentElement.lang).toBe("en");
  });

  it("falls back to the browser language, then to Russian", () => {
    expect(readLocale(["kk-KZ", "ru"])).toBe("kk");
    expect(readLocale(["de-DE", "en-US"])).toBe("en");
    expect(readLocale(["de-DE"])).toBe("ru");
  });
});

describe("no-flash script in index.html", () => {
  it("reads the same storage keys as the app", () => {
    const html = readFileSync("index.html", "utf8");
    expect(html).toContain(`localStorage.getItem("${THEME_KEY}")`);
    expect(html).toContain(`localStorage.getItem("${LOCALE_KEY}")`);
  });
});

describe("chrome colour", () => {
  it("blends with the page in a tab and with the rail when installed", async () => {
    const { palettes } = await import("@nova/ui-tokens");
    expect(chromeColor("light", false)).toBe(palettes.light.paper);
    expect(chromeColor("dark", false)).toBe(palettes.dark.paper);
    expect(chromeColor("light", true)).toBe(palettes.light.rail);
    expect(chromeColor("dark", true)).toBe(palettes.dark.rail);
  });

  it("is repeated in index.html with the same token values", async () => {
    const { palettes } = await import("@nova/ui-tokens");
    const html = readFileSync("index.html", "utf8");
    for (const theme of ["light", "dark"] as const) {
      expect(html).toContain(`"${palettes[theme].paper}"`);
      expect(html).toContain(`"${palettes[theme].rail}"`);
    }
  });
});

describe("theme-color meta", () => {
  it("matches the page background of the active theme", async () => {
    const { palettes } = await import("@nova/ui-tokens");
    renderWithProviders(<Probe />);
    const meta = () => document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    expect(meta()?.content).toBe(palettes.light.paper);
    await userEvent.click(screen.getByRole("button", { name: "dark" }));
    expect(meta()?.content).toBe(palettes.dark.paper);
  });
});

describe("last journal", () => {
  it("remembers the group, subject and term per account", () => {
    writeLastJournal("u1", { group: "g1", subject: "s1", term: "t1" });
    expect(readLastJournal("u1")).toEqual({ group: "g1", subject: "s1", term: "t1" });
    expect(readLastJournal("u2")).toBeNull();
  });

  it("ignores garbage in storage", () => {
    localStorage.setItem("nova.journal.u1", "{not json");
    expect(readLastJournal("u1")).toBeNull();
    localStorage.setItem("nova.journal.u1", JSON.stringify({ group: 3, subject: "s" }));
    expect(readLastJournal("u1")).toBeNull();
  });
});
