import { ApiError, type ApiClient } from "./index.js";
import type { GradeOut } from "./grades.js";

/** One server-sent event: its name (`message` when the server gave none) and its data. */
export interface ServerEvent {
  event: string;
  data: string;
}

/**
 * Server-sent events from a response body, as they arrive. Comments (`: ping`) are skipped.
 * `fetch` instead of `EventSource`: the access token goes in the `Authorization` header,
 * which `EventSource` cannot send.
 */
export async function* readServerEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<ServerEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n?/g, "\n");
      let end: number;
      while ((end = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        let event = "message";
        const data: string[] = [];
        for (const line of block.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
        }
        if (data.length > 0) yield { event, data: data.join("\n") };
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export interface LiveGradesOptions {
  signal?: AbortSignal;
  /** First pause before reconnecting, doubled after each failure up to 30 s. Default 2 s. */
  retryMs?: number;
}

const MAX_RETRY_MS = 30_000;

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

/**
 * DF15: call `onGrade` for each of my grades saved from now on, until `signal` aborts.
 * The server ends a stream when the access token would expire; this reconnects with a
 * fresh token, and after network failures with a growing pause. Resolves when aborted,
 * or at once for a role without live grades (403).
 */
export async function watchLiveGrades(
  client: ApiClient,
  onGrade: (grade: GradeOut) => void,
  { signal, retryMs = 2_000 }: LiveGradesOptions = {},
): Promise<void> {
  let wait = retryMs;
  while (!signal?.aborted) {
    try {
      const body = await client.stream("/grades/live", signal ? { signal } : {});
      wait = retryMs; // connected: the next drop starts the pauses over
      for await (const message of readServerEvents(body)) {
        if (message.event === "grade") onGrade(JSON.parse(message.data) as GradeOut);
      }
      continue; // the server closed the stream on time: reconnect at once
    } catch (error) {
      if (signal?.aborted) return;
      if (error instanceof ApiError && error.isForbidden) return;
    }
    await pause(wait, signal);
    wait = Math.min(wait * 2, MAX_RETRY_MS);
  }
}
