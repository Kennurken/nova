import { describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient } from "./index.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function setup(response: () => Response | Promise<Response>, token: string | null = "t0k3n") {
  const fetchMock = vi.fn<typeof fetch>(async () => response());
  const client = createApiClient({
    baseUrl: "https://api.test/v1/",
    getAccessToken: () => token,
    getLocale: () => "kk",
    fetch: fetchMock,
  });
  const lastCall = () => {
    const call = fetchMock.mock.calls.at(-1);
    if (!call) throw new Error("fetch was not called");
    return { url: String(call[0]), init: call[1] ?? {} };
  };
  return { client, fetchMock, lastCall };
}

describe("createApiClient", () => {
  it("joins the base url, path and query", async () => {
    const { client, lastCall } = setup(() => json({ ok: true }));
    await client.get("/groups", { query: { page: 2, q: "ИС 21", skip: undefined, none: null } });
    expect(lastCall().url).toBe("https://api.test/v1/groups?page=2&q=%D0%98%D0%A1+21");
  });

  it("sends the token in the Authorization header, never in the url", async () => {
    const { client, lastCall } = setup(() => json({}));
    await client.get("me");
    const { url, init } = lastCall();
    expect(init.headers).toMatchObject({
      Authorization: "Bearer t0k3n",
      "Accept-Language": "kk",
      Accept: "application/json",
    });
    expect(url).not.toContain("t0k3n");
  });

  it("omits Authorization when signed out", async () => {
    const { client, lastCall } = setup(() => json({}), null);
    await client.get("health");
    expect(lastCall().init.headers).not.toHaveProperty("Authorization");
  });

  it("serialises a json body", async () => {
    const { client, lastCall } = setup(() => json({ id: "1" }, 201));
    const created = await client.post<{ id: string }>("grades", { value: 87 });
    expect(created).toEqual({ id: "1" });
    expect(lastCall().init).toMatchObject({ method: "POST", body: '{"value":87}' });
    expect(lastCall().init.headers).toMatchObject({ "Content-Type": "application/json" });
  });

  it("returns undefined for 204", async () => {
    const { client } = setup(() => new Response(null, { status: 204 }));
    await expect(client.delete("sessions/1")).resolves.toBeUndefined();
  });

  it("throws ApiError with the server message and code", async () => {
    const { client } = setup(() => json({ message: "Нет доступа", code: "forbidden" }, 403));
    const error = await client.get("grades").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 403, message: "Нет доступа", code: "forbidden" });
    expect((error as ApiError).isForbidden).toBe(true);
  });

  it("reads FastAPI's detail field", async () => {
    const { client } = setup(() => json({ detail: "Not authenticated" }, 401));
    const error = await client.get("me").catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 401, message: "Not authenticated" });
    expect((error as ApiError).isUnauthorized).toBe(true);
  });

  it("survives a non-json error body", async () => {
    const { client } = setup(() => new Response("<h1>Bad Gateway</h1>", { status: 502 }));
    const error = await client.get("me").catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 502, details: "<h1>Bad Gateway</h1>" });
  });

  it("turns a failed fetch into a network ApiError", async () => {
    const { client } = setup(() => Promise.reject(new TypeError("Failed to fetch")));
    const error = await client.get("me").catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 0, code: "network_error" });
    expect((error as ApiError).isNetworkError).toBe(true);
  });

  it("lets an abort pass through untouched", async () => {
    const abort = new DOMException("Aborted", "AbortError");
    const { client } = setup(() => Promise.reject(abort));
    await expect(client.get("me")).rejects.toBe(abort);
  });
});
