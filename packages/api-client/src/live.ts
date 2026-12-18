import { ApiError, type ApiClient } from "./index.js";
import type { GradeOut } from "./grades.js";

/** One server-sent event: its name (`message` when the server gave none) and its data. */
export interface ServerEvent {
  event: string;
  data: string;
}

/** One event block (the lines before a blank line), or `null` when it carries no data. */
function parseEvent(block: string): ServerEvent | null {
  let event = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
  }
  return data.length > 0 ? { event, data: data.join("\n") } : null;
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
      buffer += (done ? decoder.decode() : decoder.decode(value, { stream: true })).replace(
        /\r\n?/g,
        "\n",
      );
      let end: number;
      while ((end = buffer.indexOf("\n\n")) !== -1) {
        const message = parseEvent(buffer.slice(0, end));
        buffer = buffer.slice(end + 2);
        if (message) yield message;
      }
      if (done) {
        // The body ended without the closing blank line: the last event is still whole.
        const message = parseEvent(buffer);
        if (message) yield message;
        return;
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

/** Wait `ms`, or less if `signal` aborts. Leaves no listener or timer behind either way. */
export function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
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
