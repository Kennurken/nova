import type { Role } from "@nova/types";
import type { ApiClient } from "./index.js";

/** What the sign-in flow asks for next (`services/api/app/auth/service.py`, `Status`). */
export type SignInStatus =
  "ok" | "password_change_required" | "totp_enrollment_required" | "totp_required";

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  /** Lifetime of the access token, in seconds. */
  expires_in: number;
}

/**
 * One step of the sign-in flow. `tokens` arrive only with `status: "ok"`;
 * every other status carries a short-lived `challenge_token` for the next step.
 */
export interface SignInStep {
  status: SignInStatus;
  challenge_token: string | null;
  tokens: TokenPair | null;
  /** Shown once, right after TOTP enrolment. */
  recovery_codes: string[] | null;
}

export interface TotpEnrollment {
  secret: string;
  otpauth_uri: string;
}

export interface UniversityRef {
  id: string;
  slug: string;
  name: string;
}

export interface Me {
  id: string;
  kind: "user" | "platform";
  login: string;
  /** From the structure import; `null` for accounts issued by hand and platform admins. */
  full_name: string | null;
  role: Role;
  university_id: string | null;
  university: UniversityRef | null;
  session_id: string;
}

export interface SignInRequest {
  /** University slug, for example `demo`. */
  university: string;
  login: string;
  password: string;
  device_name?: string;
}

/** Second factor: exactly one of a 6–8 digit code or a recovery code. */
export type SecondFactor = { code: string } | { recovery_code: string };

/** Typed calls for `/auth/*`. Tokens are not stored here: the caller owns them. */
export function createAuthApi(client: ApiClient) {
  return {
    signIn: (body: SignInRequest) => client.post<SignInStep>("/auth/login", body),
    changeInitialPassword: (challengeToken: string, newPassword: string) =>
      client.post<SignInStep>("/auth/password/initial", {
        challenge_token: challengeToken,
        new_password: newPassword,
      }),
    startTotpEnrollment: (challengeToken: string) =>
      client.post<TotpEnrollment>("/auth/totp/enroll", { challenge_token: challengeToken }),
    confirmTotpEnrollment: (challengeToken: string, code: string) =>
      client.post<SignInStep>("/auth/totp/enroll/confirm", {
        challenge_token: challengeToken,
        code,
      }),
    verifySecondFactor: (challengeToken: string, factor: SecondFactor) =>
      client.post<SignInStep>("/auth/login/totp", { challenge_token: challengeToken, ...factor }),
    refresh: (refreshToken: string) =>
      client.post<TokenPair>("/auth/refresh", { refresh_token: refreshToken }),
    me: (signal?: AbortSignal) => client.get<Me>("/auth/me", signal ? { signal } : {}),
    signOut: () => client.post<undefined>("/auth/logout"),
  };
}

export type AuthApi = ReturnType<typeof createAuthApi>;
