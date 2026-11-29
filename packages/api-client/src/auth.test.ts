import { describe, expect, it, vi } from "vitest";
import { createAuthApi } from "./auth.js";
import { createApiClient } from "./index.js";

function setup(body: unknown = { status: "ok" }) {
  const fetchMock = vi.fn<typeof fetch>(
    async () =>
      new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }),
  );
  const auth = createAuthApi(createApiClient({ baseUrl: "https://api.test", fetch: fetchMock }));
  const lastCall = () => {
    const call = fetchMock.mock.calls.at(-1);
    if (!call) throw new Error("fetch was not called");
    const init = call[1] ?? {};
    return {
      url: String(call[0]),
      method: init.method,
      body: init.body === undefined ? undefined : (JSON.parse(String(init.body)) as unknown),
    };
  };
  return { auth, lastCall };
}

describe("createAuthApi", () => {
  it("signs in with the university slug", async () => {
    const { auth, lastCall } = setup({ status: "totp_required", challenge_token: "c1" });
    const step = await auth.signIn({ university: "demo", login: "t.aliyeva", password: "pw" });
    expect(step.status).toBe("totp_required");
    expect(lastCall()).toEqual({
      url: "https://api.test/auth/login",
      method: "POST",
      body: { university: "demo", login: "t.aliyeva", password: "pw" },
    });
  });

  it("sends a code or a recovery code as the second factor, never both", async () => {
    const { auth, lastCall } = setup();
    await auth.verifySecondFactor("c1", { code: "123456" });
    expect(lastCall().body).toEqual({ challenge_token: "c1", code: "123456" });
    await auth.verifySecondFactor("c1", { recovery_code: "abcd-efgh-jk" });
    expect(lastCall().body).toEqual({ challenge_token: "c1", recovery_code: "abcd-efgh-jk" });
  });

  it("maps every step of the flow to its endpoint", async () => {
    const { auth, lastCall } = setup();
    await auth.changeInitialPassword("c1", "new-pass");
    expect(lastCall()).toMatchObject({
      url: "https://api.test/auth/password/initial",
      body: { challenge_token: "c1", new_password: "new-pass" },
    });
    await auth.startTotpEnrollment("c2");
    expect(lastCall().url).toBe("https://api.test/auth/totp/enroll");
    await auth.confirmTotpEnrollment("c2", "654321");
    expect(lastCall()).toMatchObject({
      url: "https://api.test/auth/totp/enroll/confirm",
      body: { challenge_token: "c2", code: "654321" },
    });
    await auth.refresh("r1");
    expect(lastCall()).toMatchObject({
      url: "https://api.test/auth/refresh",
      body: { refresh_token: "r1" },
    });
    await auth.me();
    expect(lastCall()).toMatchObject({ url: "https://api.test/auth/me", method: "GET" });
    await auth.signOut();
    expect(lastCall()).toMatchObject({ url: "https://api.test/auth/logout", method: "POST" });
  });
});
