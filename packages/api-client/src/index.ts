import type { Locale } from "@nova/types";

type MaybePromise<T> = T | Promise<T>;

export interface ApiClientOptions {
  /** API origin with an optional path prefix, for example `https://api.example.kz/v1`. */
  baseUrl: string;
  /** Returns the current access token, or `null` when signed out. */
  getAccessToken?: () => MaybePromise<string | null>;
  /** Returns the interface language, sent as `Accept-Language`. */
  getLocale?: () => Locale;
  /** Custom `fetch`, for tests and for React Native. Defaults to the global one. */
  fetch?: typeof fetch;
}

export type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  query?: Readonly<Record<string, QueryValue>>;
  body?: unknown;
  signal?: AbortSignal;
  headers?: Readonly<Record<string, string>>;
}

/** A response with a non-2xx status. `status` is 0 when the request never reached the server. */
export class ApiError extends Error {
  readonly status: number;
  /** Machine-readable code from the API body, when present. */
  readonly code: string | undefined;
  readonly details: unknown;

  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }

  get isNetworkError(): boolean {
    return this.status === 0;
  }
}

export interface ApiClient {
  request<T>(method: string, path: string, options?: RequestOptions): Promise<T>;
  get<T>(path: string, options?: Omit<RequestOptions, "body">): Promise<T>;
  post<T>(path: string, body?: unknown, options?: Omit<RequestOptions, "body">): Promise<T>;
  put<T>(path: string, body?: unknown, options?: Omit<RequestOptions, "body">): Promise<T>;
  patch<T>(path: string, body?: unknown, options?: Omit<RequestOptions, "body">): Promise<T>;
  delete<T>(path: string, options?: Omit<RequestOptions, "body">): Promise<T>;
  /** GET a long-lived response (server-sent events) and hand over its unread body. */
  stream(path: string, options?: Omit<RequestOptions, "body">): Promise<ReadableStream<Uint8Array>>;
}

function buildUrl(baseUrl: string, path: string, query: RequestOptions["query"]): string {
  const url = `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== null && value !== undefined) params.set(key, String(value));
  }
  const search = params.toString();
  return search ? `${url}?${search}` : url;
}

async function readBody(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  const text = await response.text();
  if (text === "") return undefined;
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("json")) return text;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function errorFrom(status: number, statusText: string, body: unknown): ApiError {
  let message = statusText || `HTTP ${status}`;
  let code: string | undefined;
  if (body !== null && typeof body === "object") {
    const fields = body as Record<string, unknown>;
    // FastAPI puts the reason in `detail`; our own errors use `message` and `code`.
    if (typeof fields["message"] === "string") message = fields["message"];
    else if (typeof fields["detail"] === "string") message = fields["detail"];
    if (typeof fields["code"] === "string") code = fields["code"];
  }
  return new ApiError(status, message, code, body);
}

/**
 * Thin typed wrapper over `fetch` shared by web and mobile.
 * The access token travels only in the `Authorization` header, never in the URL.
 * Typed endpoints generated from the OpenAPI schema arrive with step B0.
 */
export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);

  async function send(
    method: string,
    path: string,
    { query, body, signal, headers }: RequestOptions,
    accept: string,
  ): Promise<Response> {
    const requestHeaders: Record<string, string> = { Accept: accept, ...headers };
    const token = await options.getAccessToken?.();
    if (token) requestHeaders["Authorization"] = `Bearer ${token}`;
    const locale = options.getLocale?.();
    if (locale) requestHeaders["Accept-Language"] = locale;

    const init: RequestInit = { method, headers: requestHeaders };
    if (body !== undefined) {
      requestHeaders["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }
    if (signal) init.signal = signal;

    try {
      return await doFetch(buildUrl(options.baseUrl, path, query), init);
    } catch (cause) {
      if (cause instanceof Error && cause.name === "AbortError") throw cause;
      throw new ApiError(0, "Network request failed", "network_error", cause);
    }
  }

  async function request<T>(method: string, path: string, opts: RequestOptions = {}): Promise<T> {
    const response = await send(method, path, opts, "application/json");
    const payload = await readBody(response);
    if (!response.ok) throw errorFrom(response.status, response.statusText, payload);
    return payload as T;
  }

  async function stream(
    path: string,
    opts: Omit<RequestOptions, "body"> = {},
  ): Promise<ReadableStream<Uint8Array>> {
    const response = await send("GET", path, opts, "text/event-stream");
    if (!response.ok) {
      throw errorFrom(response.status, response.statusText, await readBody(response));
    }
    if (!response.body) throw new ApiError(0, "The response has no body", "network_error");
    return response.body;
  }

  return {
    request,
    get: (path, opts) => request("GET", path, opts),
    post: (path, body, opts) => request("POST", path, { ...opts, body }),
    put: (path, body, opts) => request("PUT", path, { ...opts, body }),
    patch: (path, body, opts) => request("PATCH", path, { ...opts, body }),
    delete: (path, opts) => request("DELETE", path, opts),
    stream,
  };
}

export * from "./auth.js";
export * from "./bookings.js";
export * from "./contacts.js";
export * from "./forecast.js";
export * from "./grades.js";
export * from "./help.js";
export * from "./leads.js";
export * from "./live.js";
export * from "./profiles.js";
export * from "./ratings.js";
export * from "./shop.js";
export * from "./structure.js";
export * from "./students.js";
