import "server-only";

import type { ApiErrorBody } from "@/types/football";

import { ERROR_MESSAGE, ERROR_STATUS, type FootballError } from "./errors";

/**
 * JSON success response the CDN may share between visitors until the server-side cache entry
 * expires, so CDN age plus in-process age never exceeds the cache lifetime.
 */
export function cachedJson(body: unknown, expiresAt: number, now: number = Date.now()): Response {
  const sMaxAge = Math.max(1, Math.ceil((expiresAt - now) / 1000));
  return Response.json(body, {
    headers: {
      // No stale-while-revalidate: browsers apply it as well, so polls and manual refreshes inside
      // its window would show the previous response. max-age=0 makes browsers always ask again.
      "Cache-Control": `public, max-age=0, s-maxage=${sMaxAge}`,
    },
  });
}

/** Error response with a fixed message per code. Never cached; 429s carry Retry-After. */
export function errorResponse(error: FootballError): Response {
  const body: ApiErrorBody = { error: { code: error.code, message: ERROR_MESSAGE[error.code] } };
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (error.retryAfterSeconds !== undefined) {
    body.error.retryAfterSeconds = error.retryAfterSeconds;
    headers["Retry-After"] = String(error.retryAfterSeconds);
  }
  return Response.json(body, { status: ERROR_STATUS[error.code], headers });
}
