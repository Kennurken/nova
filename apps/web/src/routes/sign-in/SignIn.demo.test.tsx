import { screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { navigate, authApi, settleSignIn } = vi.hoisted(() => ({
  navigate: vi.fn(),
  authApi: {
    signIn: vi.fn(),
    changeInitialPassword: vi.fn(),
    startTotpEnrollment: vi.fn(),
    confirmTotpEnrollment: vi.fn(),
    verifySecondFactor: vi.fn(),
  },
  settleSignIn: vi.fn(),
}));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
vi.mock("../../lib/authStore", () => ({ authApi, settleSignIn }));

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

// `VITE_DEMO` is folded in when the module is evaluated, so load a fresh copy under the flag.
async function renderDemoSignIn() {
  vi.stubEnv("VITE_DEMO", "1");
  vi.resetModules();
  const { SignIn } = await import("./SignIn");
  const { renderWithProviders } = await import("../../test/render");
  return renderWithProviders(<SignIn />);
}

describe("SignIn in the demo build", () => {
  it("fills login and password from a role button", async () => {
    const user = userEvent.setup();
    await renderDemoSignIn();

    await user.click(await screen.findByRole("button", { name: "Куратор" }));
    expect((screen.getByLabelText(/^Логин или ИИН/) as HTMLInputElement).value).toBe("c.kassymova");
    expect((screen.getByLabelText(/^Пароль/) as HTMLInputElement).value).toBe("demo-password-2026");
    expect(screen.getByRole("button", { name: "Куратор" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("shows the live code of the account next to the code field and fills it in", async () => {
    authApi.signIn.mockResolvedValue({
      status: "totp_required",
      challenge_token: "c1",
      tokens: null,
      recovery_codes: null,
    });
    const user = userEvent.setup();
    await renderDemoSignIn();

    await user.click(await screen.findByRole("button", { name: "Куратор" }));
    await user.click(screen.getByRole("button", { name: "Войти" }));

    const fill = await screen.findByRole("button", { name: "Подставить" });
    await user.click(fill);
    const field = screen.getByLabelText(/^Код/) as HTMLInputElement;
    expect(field.value).toMatch(/^\d{6}$/);
  });
});
