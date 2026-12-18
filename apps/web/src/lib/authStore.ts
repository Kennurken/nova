import {
  createApiClient,
  createAuthApi,
  createGradesApi,
  createBookingsApi,
  createForecastApi,
  createStructureApi,
  createLeadsApi,
  createProfilesApi,
  createRatingsApi,
  createShopApi,
  createStudentsApi,
  type Me,
  type SignInStep,
} from "@nova/api-client";
import { readLocale } from "./prefs";

/**
 * Static hosting with no API behind it (DEMO-U0): `demo/mockApi.ts` answers from
 * `demo/accounts.ts` instead. Loaded through a dynamic import so a real build (no
 * `VITE_DEMO`) never pulls the fictional roster into its bundle — `pnpm build` ships
 * none of this, only `pnpm build:demo` does.
 */
const isDemoMode = (import.meta.env.VITE_DEMO as string | undefined) === "1";
const demoFetchModule = isDemoMode ? import("../demo/mockApi") : null;

async function demoFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (!demoFetchModule) throw new Error("demoFetch called without VITE_DEMO");
  const { demoFetch: fetchImpl } = await demoFetchModule;
  return fetchImpl(input, init);
}

const REFRESH_KEY = "nova.refresh";

export type AuthStatus = "loading" | "signed-out" | "signed-in";

export interface AuthState {
  status: AuthStatus;
  me: Me | null;
}

function readRefreshToken(): string | null {
  try {
    return sessionStorage.getItem(REFRESH_KEY);
  } catch {
    return null;
  }
}

function writeRefreshToken(token: string | null): void {
  try {
    if (token === null) sessionStorage.removeItem(REFRESH_KEY);
    else sessionStorage.setItem(REFRESH_KEY, token);
  } catch {
    // Private mode or blocked storage: the session lasts this page view only.
  }
}

// The access token lives in memory only: an XSS payload that runs can still steal it
// for as long as the tab is open, but it leaves nothing behind in storage for a later
// read. The refresh token sits in sessionStorage instead of localStorage so it dies
// with the tab, trading "survives a reload" for "doesn't survive a closed tab" (see
// docs/SECURITY_MODEL.md, "Хранение токенов в вебе").
let accessToken: string | null = null;
let refreshToken: string | null = readRefreshToken();
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let state: AuthState = { status: "loading", me: null };
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSnapshot(): AuthState {
  return state;
}

const apiBaseUrl = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:8000";

export const apiClient = createApiClient({
  baseUrl: apiBaseUrl,
  getAccessToken: () => accessToken,
  getLocale: () => readLocale(),
  ...(isDemoMode ? { fetch: demoFetch } : {}),
});

export const authApi = createAuthApi(apiClient);
export const gradesApi = createGradesApi(apiClient);
export const structureApi = createStructureApi(apiClient);
export const bookingsApi = createBookingsApi(apiClient);
export const studentsApi = createStudentsApi(apiClient);
export const profilesApi = createProfilesApi(apiClient);
export const ratingsApi = createRatingsApi(apiClient);
export const forecastApi = createForecastApi(apiClient);
export const leadsApi = createLeadsApi(apiClient);
export const shopApi = createShopApi(apiClient);
export const isDemo = isDemoMode;

function scheduleRefresh(expiresInSeconds: number): void {
  clearTimeout(refreshTimer);
  const delayMs = Math.max((expiresInSeconds - 30) * 1000, 5_000);
  refreshTimer = setTimeout(() => void silentRefresh(), delayMs);
}

function storeTokens(tokens: {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}): void {
  accessToken = tokens.access_token;
  refreshToken = tokens.refresh_token;
  writeRefreshToken(tokens.refresh_token);
  scheduleRefresh(tokens.expires_in);
}

function forgetTokens(): void {
  accessToken = null;
  refreshToken = null;
  writeRefreshToken(null);
  clearTimeout(refreshTimer);
}

async function silentRefresh(): Promise<boolean> {
  if (!refreshToken) return false;
  try {
    storeTokens(await authApi.refresh(refreshToken));
    return true;
  } catch {
    forgetTokens();
    state = { status: "signed-out", me: null };
    emit();
    return false;
  }
}

let readyPromise: Promise<void> | null = null;

/** Resolves once the boot-time session check (silent refresh + `me`) has settled. */
export function ensureReady(): Promise<void> {
  readyPromise ??= bootstrap();
  return readyPromise;
}

async function bootstrap(): Promise<void> {
  if (!refreshToken || !(await silentRefresh())) {
    state = { status: "signed-out", me: null };
    emit();
    return;
  }
  try {
    state = { status: "signed-in", me: await authApi.me() };
  } catch {
    forgetTokens();
    state = { status: "signed-out", me: null };
  }
  emit();
}

/** Applies a finished sign-in step: stores tokens and loads `me`. A no-op before `status: "ok"`. */
export async function settleSignIn(step: SignInStep): Promise<void> {
  if (step.status !== "ok" || !step.tokens) return;
  storeTokens(step.tokens);
  state = { status: "signed-in", me: await authApi.me() };
  emit();
}

export async function signOut(): Promise<void> {
  try {
    await authApi.signOut();
  } catch {
    // Best effort: the tokens are forgotten locally either way.
  }
  forgetTokens();
  state = { status: "signed-out", me: null };
  emit();
}
