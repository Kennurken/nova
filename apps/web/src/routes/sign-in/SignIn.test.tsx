import { screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { ApiError } from "@nova/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { SignIn } from "./SignIn";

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

// jsdom reports a Russian browser (src/test/setup.ts), so the flow renders in Russian.
async function fillCredentials(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/^Вуз/), "demo");
  await user.type(screen.getByLabelText(/^Логин или ИИН/), "t.aliyeva");
  await user.type(screen.getByLabelText(/^Пароль/), "temporary-pass");
  await user.click(screen.getByRole("button", { name: "Войти" }));
}

describe("SignIn", () => {
  it("walks password change, TOTP enrolment and recovery codes through to the cabinet", async () => {
    authApi.signIn.mockResolvedValue({
      status: "password_change_required",
      challenge_token: "c1",
      tokens: null,
      recovery_codes: null,
    });
    authApi.changeInitialPassword.mockResolvedValue({
      status: "totp_enrollment_required",
      challenge_token: "c2",
      tokens: null,
      recovery_codes: null,
    });
    authApi.startTotpEnrollment.mockResolvedValue({
      secret: "ABCDEFGHIJKLMNOP",
      otpauth_uri: "otpauth://totp/Nova:t.aliyeva?secret=ABCDEFGHIJKLMNOP",
    });
    authApi.confirmTotpEnrollment.mockResolvedValue({
      status: "ok",
      challenge_token: null,
      tokens: { access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 900 },
      recovery_codes: ["aaaa-1111", "bbbb-2222"],
    });

    const user = userEvent.setup();
    renderWithProviders(<SignIn />);
    await fillCredentials(user);

    expect(await screen.findByRole("heading", { name: "Задайте новый пароль" })).toBeTruthy();
    await user.type(screen.getByLabelText(/^Новый пароль/), "a-very-long-new-password");
    await user.type(screen.getByLabelText(/^Повторите пароль/), "a-very-long-new-password");
    await user.click(screen.getByRole("button", { name: "Продолжить" }));

    expect(await screen.findByRole("heading", { name: "Включите второй фактор" })).toBeTruthy();
    expect(screen.getByText("ABCD EFGH IJKL MNOP")).toBeTruthy();
    await user.type(screen.getByLabelText(/^6-значный код/), "123456");
    await user.click(screen.getByRole("button", { name: "Продолжить" }));

    expect(
      await screen.findByRole("heading", { name: "Сохраните коды восстановления" }),
    ).toBeTruthy();
    expect(screen.getByText("aaaa-1111")).toBeTruthy();
    expect(settleSignIn).toHaveBeenCalledTimes(1);

    const continueButton = screen.getByRole("button", { name: "Перейти в кабинет" });
    expect(continueButton.hasAttribute("disabled")).toBe(true);
    await user.click(screen.getByLabelText(/сохранил эти коды/));
    expect(continueButton.hasAttribute("disabled")).toBe(false);
    await user.click(continueButton);
    expect(navigate).toHaveBeenCalledWith({ to: "/" });
  });

  it("shows an error and stays on the credentials step for a wrong password", async () => {
    authApi.signIn.mockRejectedValue(
      new ApiError(401, "Invalid login or password", "invalid_credentials"),
    );
    const user = userEvent.setup();
    renderWithProviders(<SignIn />);
    await fillCredentials(user);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Неверный логин, пароль или вуз.");
    expect(screen.getByRole("heading", { name: "Вход в кабинет" })).toBeTruthy();
    // The fields are marked and tied to the message under the form.
    const password = screen.getByLabelText(/^Пароль/);
    expect(password.getAttribute("aria-invalid")).toBe("true");
    expect(password.getAttribute("aria-describedby")).toBe(alert.id);
    const submit = screen.getByRole("button", { name: "Войти" });
    expect(submit.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("moves focus to the first field of each new step and back again", async () => {
    authApi.signIn.mockResolvedValue({
      status: "totp_required",
      challenge_token: "c1",
      tokens: null,
      recovery_codes: null,
    });
    const user = userEvent.setup();
    renderWithProviders(<SignIn />);
    await fillCredentials(user);

    const code = await screen.findByLabelText(/^Код/);
    await vi.waitFor(() => expect(document.activeElement).toBe(code));

    await user.click(screen.getByRole("button", { name: "Назад" }));
    expect(await screen.findByRole("heading", { name: "Вход в кабинет" })).toBeTruthy();
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/^Вуз/)));
  });

  it("puts the form inside the main landmark", () => {
    renderWithProviders(<SignIn />);
    const main = screen.getByRole("main");
    expect(main.contains(screen.getByRole("button", { name: "Войти" }))).toBe(true);
  });

  it("does not show the demo quick sign-in in a real build", () => {
    renderWithProviders(<SignIn />);
    expect(screen.queryByText("Войти как")).toBeNull();
  });

  it("goes straight to the cabinet when no second factor or password change is needed", async () => {
    authApi.signIn.mockResolvedValue({
      status: "ok",
      challenge_token: null,
      tokens: { access_token: "a", refresh_token: "r", token_type: "bearer", expires_in: 900 },
      recovery_codes: null,
    });
    const user = userEvent.setup();
    renderWithProviders(<SignIn />);
    await fillCredentials(user);

    await vi.waitFor(() => expect(navigate).toHaveBeenCalledWith({ to: "/" }));
    expect(settleSignIn).toHaveBeenCalledTimes(1);
  });

  it("shows its own message for a blank field instead of the browser's own-language one", async () => {
    const user = userEvent.setup();
    renderWithProviders(<SignIn />);
    await user.type(screen.getByLabelText(/^Вуз/), "demo");
    await user.type(screen.getByLabelText(/^Логин или ИИН/), "t.aliyeva");
    // Password left blank.
    await user.click(screen.getByRole("button", { name: "Войти" }));

    expect(await screen.findByText("Заполните все поля.")).toBeTruthy();
    expect(authApi.signIn).not.toHaveBeenCalled();
  });
});
