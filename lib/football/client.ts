import "server-only";

import { classifyUpstreamError, type FootballError } from "./errors";
import type { ApiEnvelope } from "./upstream-types";

export type UpstreamResult<T> = { ok: true; data: T[] } | { ok: false; error: FootballError };

export interface ApiFootballClient {
  get<T>(path: "/fixtures", params: Record<string, string>): Promise<UpstreamResult<T>>;
}

export interface ClientOptions {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const fail = (code: FootballError["code"]): { ok: false; error: FootballError } => ({ ok: false, error: { code, upstreamKeys: [] } });

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

/**
 * Minimal API-Football v3 client: GET only, and the `x-apisports-key` header is the only one it sets,
 * because API-Sports rejects requests that carry extra custom headers.
 */
export function createApiFootballClient({ baseUrl, apiKey, fetchImpl = fetch, timeoutMs = 8_000 }: ClientOptions): ApiFootballClient {
  return {
    async get<T>(path: "/fixtures", params: Record<string, string>): Promise<UpstreamResult<T>> {
      const url = new URL(`${baseUrl}${path}`);
      for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);

      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: "GET",
          headers: { "x-apisports-key": apiKey },
          // No `cache` option on purpose: "no-store" makes the runtime add Cache-Control and Pragma
          // request headers. Next's data cache is opt-in, so the default mode stores nothing either;
          // the service layer decides how long results live.
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        const code = isTimeout(error) ? "UPSTREAM_TIMEOUT" : "UPSTREAM_ERROR";
        console.warn(`[football] ${path} request failed: ${code}`);
        return fail(code);
      }

      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        // Non-JSON (e.g. a proxy's HTML error page) is handled below as UPSTREAM_ERROR.
      }
      const envelope = body && typeof body === "object" ? (body as ApiEnvelope<T>) : null;

      const error = classifyUpstreamError(response.status, envelope?.errors, response.headers.get("retry-after"));
      if (error) {
        // Codes and error keys only: upstream messages can quote request details.
        console.warn(`[football] ${path} upstream error: ${error.code} (http ${response.status}; keys: ${error.upstreamKeys.join(",") || "none"})`);
        return { ok: false, error };
      }
      if (!response.ok || !envelope || !Array.isArray(envelope.response)) {
        console.warn(`[football] ${path} unusable response (http ${response.status})`);
        return fail("UPSTREAM_ERROR");
      }
      return { ok: true, data: envelope.response };
    },
  };
}
