/** Who is signed in. The refresh token sits in the phone's secure storage, nothing else does. */
import {
  ApiError,
  createApiClient,
  createAuthApi,
  createGradesApi,
  createStructureApi,
  type Me,
  type SignInRequest,
  type SignInStatus,
} from "@nova/api-client";
import * as SecureStore from "expo-secure-store";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getLocale } from "./prefs";
import { createTokens } from "./tokens";

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "https://77-110-89-7.sslip.io";
const REFRESH_KEY = "nova.refresh";

/** Sign-in and refresh carry their own proof, so they go without an access token. */
const openAuth = createAuthApi(createApiClient({ baseUrl: API_URL, getLocale }));

let rejected = () => {};
const tokens = createTokens({
  store: {
    read: () => SecureStore.getItemAsync(REFRESH_KEY),
    write: (token) =>
      token === null
        ? SecureStore.deleteItemAsync(REFRESH_KEY)
        : SecureStore.setItemAsync(REFRESH_KEY, token, {
            keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
          }),
  },
  refresh: (token) => openAuth.refresh(token),
  onRejected: () => rejected(),
});

const client = createApiClient({ baseUrl: API_URL, getAccessToken: tokens.get, getLocale });
const auth = createAuthApi(client);
export const api = { structure: createStructureApi(client), grades: createGradesApi(client) };

export type SessionState =
  | { status: "loading" }
  /** The session is saved but the server cannot be reached. */
  | { status: "offline" }
  | { status: "signed-out" }
  | { status: "signed-in"; me: Me };

interface Session {
  state: SessionState;
  signIn(request: SignInRequest): Promise<SignInStatus>;
  signOut(): Promise<void>;
  retry(): void;
}

const Context = createContext<Session | null>(null);

async function restore(): Promise<SessionState> {
  try {
    if (!(await tokens.get())) return { status: "signed-out" };
    return { status: "signed-in", me: await auth.me() };
  } catch (error) {
    if (error instanceof ApiError && error.isUnauthorized) {
      await tokens.forget();
      return { status: "signed-out" };
    }
    return { status: "offline" };
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: "loading" });

  useEffect(() => {
    rejected = () => setState({ status: "signed-out" });
    void restore().then(setState);
  }, []);

  const value = useMemo<Session>(
    () => ({
      state,
      async signIn(request) {
        const step = await openAuth.signIn(request);
        if (step.status === "ok" && step.tokens) {
          await tokens.keep(step.tokens);
          setState({ status: "signed-in", me: await auth.me() });
        }
        return step.status;
      },
      async signOut() {
        // Best effort on the server: this phone forgets the session either way.
        await auth.signOut().catch(() => undefined);
        await tokens.forget();
        setState({ status: "signed-out" });
      },
      retry() {
        setState({ status: "loading" });
        void restore().then(setState);
      },
    }),
    [state],
  );
  return <Context value={value}>{children}</Context>;
}

export function useSession(): Session {
  const session = useContext(Context);
  if (!session) throw new Error("useSession outside SessionProvider");
  return session;
}
