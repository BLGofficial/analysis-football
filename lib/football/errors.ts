import type { ApiErrorCode } from "@/types/football";

export interface FootballError {
  code: ApiErrorCode;
  retryAfterSeconds?: number;
  /** Upstream `errors` keys (e.g. "plan", "token"), for server logs only. Messages are never kept. */
  upstreamKeys: string[];
}

/** HTTP status this app answers with for each code. Upstream faults are 502/504 so clients don't blame themselves. */
export const ERROR_STATUS: Record<ApiErrorCode, number> = {
  NOT_CONFIGURED: 500,
  BAD_REQUEST: 400,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  QUOTA_EXCEEDED: 429,
  UPSTREAM_AUTH: 502,
  PLAN_RESTRICTED: 502,
  UPSTREAM_TIMEOUT: 504,
  UPSTREAM_ERROR: 502,
};

/** Fixed, client-safe wording: upstream text is never forwarded because it can echo request details. */
export const ERROR_MESSAGE: Record<ApiErrorCode, string> = {
  NOT_CONFIGURED: "Football data is not configured on the server.",
  BAD_REQUEST: "Match id must be a positive whole number.",
  NOT_FOUND: "Match not found.",
  RATE_LIMITED: "Too many requests to the football data provider. Retrying shortly.",
  QUOTA_EXCEEDED: "The football data provider's daily request limit has been reached.",
  UPSTREAM_AUTH: "The football data provider rejected the server's credentials.",
  PLAN_RESTRICTED: "The current football data plan does not include this data.",
  UPSTREAM_TIMEOUT: "The football data provider took too long to respond.",
  UPSTREAM_ERROR: "The football data provider returned an error.",
};

interface UpstreamMessage {
  key: string;
  message: string;
}

/** Flattens API-Football's `errors` (object or array, strings or objects) into key/message pairs. */
export function normalizeUpstreamErrors(errors: unknown): UpstreamMessage[] {
  if (!errors) return [];
  const fromObject = (obj: Record<string, unknown>) =>
    Object.entries(obj).map(([key, value]) => ({ key, message: typeof value === "string" ? value : JSON.stringify(value) }));
  if (Array.isArray(errors)) {
    return errors.flatMap((item) =>
      typeof item === "string"
        ? [{ key: "", message: item }]
        : item && typeof item === "object"
          ? fromObject(item as Record<string, unknown>)
          : [],
    );
  }
  if (typeof errors === "object") return fromObject(errors as Record<string, unknown>);
  return [{ key: "", message: String(errors) }];
}

const RULES: { code: ApiErrorCode; keys: string[]; text: RegExp }[] = [
  { code: "UPSTREAM_AUTH", keys: ["token"], text: /application key|api key|credentials/i },
  // Before PLAN: the daily-limit message also says "upgrade your plan".
  { code: "QUOTA_EXCEEDED", keys: ["requests"], text: /request limit|limit for the day/i },
  { code: "RATE_LIMITED", keys: ["ratelimit"], text: /too many requests|rate ?limit/i },
  { code: "PLAN_RESTRICTED", keys: ["plan"], text: /\bplans?\b|subscription/i },
];

const DEFAULT_RATE_LIMIT_RETRY_S = 60;
const QUOTA_RETRY_S = 600;

function parseRetryAfter(header: string | null | undefined): number | undefined {
  const seconds = header && /^\d+$/.test(header.trim()) ? Number(header) : NaN;
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

/**
 * Decides whether an upstream reply is a failure. API-Football reports many failures
 * (plan limits, daily quota) with HTTP 200 and a non-empty `errors`, so both are checked.
 * @returns null when the reply is usable
 */
export function classifyUpstreamError(httpStatus: number, errors: unknown, retryAfterHeader?: string | null): FootballError | null {
  const messages = normalizeUpstreamErrors(errors);
  const httpOk = httpStatus >= 200 && httpStatus < 300;
  if (httpOk && messages.length === 0) return null;

  const upstreamKeys = messages.map((m) => m.key).filter(Boolean);
  const lowerKeys = upstreamKeys.map((k) => k.toLowerCase());
  const rule =
    RULES.find((r) => r.keys.some((k) => lowerKeys.includes(k))) ?? RULES.find((r) => messages.some((m) => r.text.test(m.message)));

  let code: ApiErrorCode = rule?.code ?? "UPSTREAM_ERROR";
  if (!rule) {
    if (httpStatus === 401 || httpStatus === 403) code = "UPSTREAM_AUTH";
    else if (httpStatus === 429) code = "RATE_LIMITED";
  }

  const error: FootballError = { code, upstreamKeys };
  if (code === "RATE_LIMITED") error.retryAfterSeconds = parseRetryAfter(retryAfterHeader) ?? DEFAULT_RATE_LIMIT_RETRY_S;
  if (code === "QUOTA_EXCEEDED") error.retryAfterSeconds = parseRetryAfter(retryAfterHeader) ?? QUOTA_RETRY_S;
  return error;
}
