/**
 * Keeps one signed-in session alive. The access token lives in memory only; the refresh
 * token is handed to `store` (SecureStore on the phone). A refresh token works once, so
 * requests that need a new pair at the same time share one refresh.
 */
import { ApiError, type TokenPair } from "@nova/api-client";

export interface TokenStore {
  read(): Promise<string | null>;
  write(token: string | null): Promise<void>;
}

/** Renew this long before the access token runs out. */
const MARGIN_MS = 30_000;

export function createTokens(options: {
  store: TokenStore;
  refresh(refreshToken: string): Promise<TokenPair>;
  /** The server no longer accepts this session. */
  onRejected(): void;
  now?: () => number;
}) {
  const now = options.now ?? Date.now;
  let access: { token: string; until: number } | null = null;
  let pending: Promise<string | null> | null = null;

  async function keep(pair: TokenPair): Promise<string> {
    // Saved first: if the app dies here, the next start still has the pair's live token.
    await options.store.write(pair.refresh_token);
    access = { token: pair.access_token, until: now() + pair.expires_in * 1000 - MARGIN_MS };
    return pair.access_token;
  }

  async function forget(): Promise<void> {
    access = null;
    await options.store.write(null);
  }

  async function renew(): Promise<string | null> {
    const refreshToken = await options.store.read();
    if (!refreshToken) return null;
    try {
      return await keep(await options.refresh(refreshToken));
    } catch (error) {
      // Offline is not a sign-out: keep the token and let the screen offer a retry.
      if (!(error instanceof ApiError) || (error.status !== 401 && error.status !== 403)) {
        throw error;
      }
      await forget();
      options.onRejected();
      return null;
    }
  }

  return {
    keep,
    forget,
    async get(): Promise<string | null> {
      if (access && now() < access.until) return access.token;
      pending ??= renew().finally(() => {
        pending = null;
      });
      return pending;
    },
  };
}
