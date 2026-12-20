/**
 * The web's demo university behind plain HTTP, to run the app without a server:
 * `pnpm demo-api`, then start the app with EXPO_PUBLIC_API_URL=http://localhost:8000
 * (Android: `adb reverse tcp:8000 tcp:8000`). Fictional data only.
 */
import { demoFetch } from "../../web/src/demo/mockApi";

declare const Bun: {
  serve(options: {
    port: number;
    hostname: string;
    fetch(request: Request): Promise<Response>;
  }): unknown;
};

Bun.serve({
  port: 8000,
  hostname: "127.0.0.1",
  async fetch(request) {
    const { pathname, search } = new URL(request.url);
    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    return demoFetch(`http://localhost:8000${pathname}${search}`, {
      method: request.method,
      headers: request.headers,
      ...(hasBody ? { body: await request.text() } : {}),
    });
  },
});
console.log("Demo API: http://localhost:8000");
