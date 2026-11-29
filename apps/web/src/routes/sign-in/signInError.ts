import { ApiError } from "@zofu/api-client";
import type { Translate } from "../../lib/i18n";

/** Turns a sign-in API error into a message the person can act on. */
export function signInErrorMessage(t: Translate, error: unknown): string {
  if (!(error instanceof ApiError)) return t("error.generic");
  if (error.isNetworkError) return t("state.offline");
  switch (error.code) {
    case "invalid_credentials":
      return t("signIn.error.invalidCredentials");
    case "invalid_totp_code":
      return t("signIn.error.invalidCode");
    case "too_many_attempts":
      return t("signIn.error.tooManyAttempts");
    case "password_too_short":
      return t("signIn.error.passwordTooShort");
    case "password_too_long":
      return t("signIn.error.passwordTooLong");
    case "password_matches_login":
      return t("signIn.error.passwordMatchesLogin");
    case "password_reused":
      return t("signIn.error.passwordReused");
    default:
      return t("error.generic");
  }
}
