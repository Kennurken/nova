import { describe, expect, it, vi } from "vitest";
import type { GradeOut } from "./grades.js";
import { ApiError, createApiClient, type ApiClient } from "./index.js";
import { readServerEvents, watchLiveGrades } from "./live.js";

function body(...chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

async function all(stream: ReadableStream<Uint8Array>) {
  const out = [];
  for await (const event of readServerEvents(stream)) out.push(event);
  return out;
}

const grade = { id: "g1", points: 88 } as GradeOut;

describe("readServerEvents", () => {
  it("joins events split across chunks and skips comments", async () => {
    const events = await all(
      body(
        ": connected\n\n",
        "event: gra",
        'de\ndata: {"id":"g1"}\n',
        "\n: ping\n\n",
        "data: x\n\n",
      ),
    );
    expect(events).toEqual([
      { event: "grade", data: '{"id":"g1"}' },
      { event: "message", data: "x" },
    ]);
  });

  it("reads CRLF line ends and multi-line data", async () => {
    expect(await all(body("event: grade\r\ndata: a\r\ndata: b\r\n\r\n"))).toEqual([
      { event: "grade", data: "a\nb" },
    ]);
  });
});

describe("watchLiveGrades", () => {
  it("hands over grades and reconnects when the server ends a stream", async () => {
    const controller = new AbortController();
    const stream = vi
      .fn<ApiClient["stream"]>()
      .mockResolvedValueOnce(body(`event: grade\ndata: ${JSON.stringify(grade)}\n\n`))
      .mockImplementationOnce(async () => {
        controller.abort();
        return body();
      });
    const onGrade = vi.fn();
    await watchLiveGrades({ stream } as unknown as ApiClient, onGrade, {
      signal: controller.signal,
    });
    expect(onGrade).toHaveBeenCalledWith(grade);
    expect(stream).toHaveBeenCalledTimes(2);
    expect(stream).toHaveBeenCalledWith("/grades/live", { signal: controller.signal });
  });

  it("stops for a role without live grades", async () => {
    const stream = vi.fn().mockRejectedValue(new ApiError(403, "Forbidden", "forbidden"));
    await watchLiveGrades({ stream } as unknown as ApiClient, vi.fn());
    expect(stream).toHaveBeenCalledTimes(1);
  });

  it("waits before trying again after a network failure", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const stream = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(0, "Network request failed", "network_error"))
      .mockImplementation(async () => {
        controller.abort();
        return body();
      });
    const done = watchLiveGrades({ stream } as unknown as ApiClient, vi.fn(), {
      signal: controller.signal,
      retryMs: 1_000,
    });
    await vi.advanceTimersByTimeAsync(999);
    expect(stream).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(stream).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});

describe("ApiClient.stream", () => {
  it("sends the token and asks for an event stream", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response(body("data: 1\n\n"), {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    );
    const client = createApiClient({
      baseUrl: "https://api.test",
      getAccessToken: () => "t",
      fetch,
    });
    await all(await client.stream("/grades/live"));
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(url).toBe("https://api.test/grades/live");
    expect(init?.headers).toMatchObject({ Accept: "text/event-stream", Authorization: "Bearer t" });
  });

  it("throws the API error of a refused stream", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
      new Response(JSON.stringify({ code: "too_many_streams", message: "Too many" }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const client = createApiClient({ baseUrl: "https://api.test", fetch });
    await expect(client.stream("/grades/live")).rejects.toMatchObject({
      status: 429,
      code: "too_many_streams",
    });
  });
});
