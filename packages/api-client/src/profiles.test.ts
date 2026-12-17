import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "./index.js";
import { createProfilesApi } from "./profiles.js";

function setup(body: unknown = {}) {
  const fetchMock = vi.fn<typeof fetch>(
    async () =>
      new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }),
  );
  const profiles = createProfilesApi(
    createApiClient({ baseUrl: "https://api.test", fetch: fetchMock }),
  );
  const lastCall = () => {
    const call = fetchMock.mock.calls.at(-1);
    if (!call) throw new Error("fetch was not called");
    const init = call[1] ?? {};
    return {
      url: String(call[0]),
      method: init.method,
      body: typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined,
    };
  };
  return { profiles, lastCall };
}

describe("createProfilesApi", () => {
  it("reads my own profile", async () => {
    const { profiles, lastCall } = setup();
    await profiles.me();
    expect(lastCall()).toMatchObject({
      url: "https://api.test/students/me/profile",
      method: "GET",
    });
  });

  it("saves about, contacts and projects whole", async () => {
    const { profiles, lastCall } = setup();
    await profiles.save({
      about: "Пишу на Python",
      contacts: { github: { value: "octocat", public: true } },
      projects: [{ title: "Бот" }],
    });
    expect(lastCall()).toEqual({
      url: "https://api.test/students/me/profile",
      method: "PUT",
      body: {
        about: "Пишу на Python",
        contacts: { github: { value: "octocat", public: true } },
        projects: [{ title: "Бот" }],
      },
    });
  });

  it("sets and removes the photo", async () => {
    const { profiles, lastCall } = setup({ photo: "data:image/jpeg;base64,x" });
    await profiles.savePhoto("data:image/jpeg;base64,x");
    expect(lastCall()).toEqual({
      url: "https://api.test/students/me/photo",
      method: "PUT",
      body: { photo: "data:image/jpeg;base64,x" },
    });
    await profiles.removePhoto();
    expect(lastCall()).toMatchObject({
      url: "https://api.test/students/me/photo",
      method: "DELETE",
    });
  });

  it("reads another student's profile by id", async () => {
    const { profiles, lastCall } = setup();
    await profiles.get("student1");
    expect(lastCall()).toMatchObject({
      url: "https://api.test/students/student1/profile",
      method: "GET",
    });
  });
});
