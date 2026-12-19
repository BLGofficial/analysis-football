import { describe, expect, it } from "vitest";

import { createApiFootballClient } from "@/lib/football/client";
import { classifyUpstreamError } from "@/lib/football/errors";

import { envelope, fixture, LEAGUES, TEAMS } from "./stubs";

const KEY = "test-key-0000000000000000000000";

interface Captured {
  url: string;
  method: string;
  headers: Record<string, string>;
  cache: RequestCache | undefined;
}

function stubFetch(respond: (url: URL) => Response | Promise<Response>) {
  const calls: Captured[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push({
      url: url.toString(),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      cache: init?.cache,
    });
    return respond(url);
  };
  return { calls, fetchImpl };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

describe("classifyUpstreamError", () => {
  it("ignores empty errors on success", () => {
    expect(classifyUpstreamError(200, [])).toBeNull();
    expect(classifyUpstreamError(200, {})).toBeNull();
    expect(classifyUpstreamError(200, undefined)).toBeNull();
  });

  it("treats a non-empty errors object on HTTP 200 as an error", () => {
    expect(classifyUpstreamError(200, { plan: "Free plans do not have access to the Next parameter." })?.code).toBe("PLAN_RESTRICTED");
    expect(
      classifyUpstreamError(200, { requests: "You have reached the request limit for the day, Go to https://dashboard.api-football.com to upgrade your plan." })?.code,
    ).toBe("QUOTA_EXCEEDED");
    expect(classifyUpstreamError(200, { live: "The Live field must contain the value all or ids." })?.code).toBe("UPSTREAM_ERROR");
  });

  it("treats a non-empty errors array on HTTP 200 as an error", () => {
    expect(classifyUpstreamError(200, ["Too many requests. Your rate limit is 10 requests per minute."])?.code).toBe("RATE_LIMITED");
  });

  it("reads auth errors from 403 bodies", () => {
    expect(classifyUpstreamError(403, { token: "Invalid API key, please check your request and credentials.", error: "4xSe" })?.code).toBe("UPSTREAM_AUTH");
  });

  it("maps a bare 429 to RATE_LIMITED with the upstream Retry-After", () => {
    expect(classifyUpstreamError(429, null, "17")).toEqual({ code: "RATE_LIMITED", retryAfterSeconds: 17, upstreamKeys: [] });
  });

  it("maps a bare 5xx to UPSTREAM_ERROR", () => {
    expect(classifyUpstreamError(503, null)?.code).toBe("UPSTREAM_ERROR");
  });
});

describe("createApiFootballClient", () => {
  it("sends only GET with the x-apisports-key header", async () => {
    const { calls, fetchImpl } = stubFetch(() => json(envelope([])));
    const client = createApiFootballClient({ baseUrl: "https://v3.football.api-sports.io", apiKey: KEY, fetchImpl });

    await client.get("/fixtures", { live: "all" });

    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("GET");
    expect(calls[0].url).toBe("https://v3.football.api-sports.io/fixtures?live=all");
    expect(calls[0].headers).toEqual({ "x-apisports-key": KEY });
  });

  it("leaves the fetch cache mode at its default", async () => {
    // cache: "no-store" makes the runtime add Cache-Control and Pragma request headers,
    // which breaks the "x-apisports-key only" rule. Freshness is the service cache's job.
    const { calls, fetchImpl } = stubFetch(() => json(envelope([])));
    const client = createApiFootballClient({ baseUrl: "https://v3.football.api-sports.io", apiKey: KEY, fetchImpl });

    await client.get("/fixtures", { live: "all" });

    expect(calls[0].cache).toBeUndefined();
  });

  it("encodes parameters instead of concatenating them", async () => {
    const { calls, fetchImpl } = stubFetch(() => json(envelope([])));
    const client = createApiFootballClient({ baseUrl: "https://v3.football.api-sports.io", apiKey: KEY, fetchImpl });

    await client.get("/fixtures", { id: "1&live=all" });

    expect(new URL(calls[0].url).searchParams.getAll("id")).toEqual(["1&live=all"]);
    expect(new URL(calls[0].url).searchParams.has("live")).toBe(false);
  });

  it("returns the response array on success", async () => {
    const item = fixture({ id: 1, league: LEAGUES.premierLeague, home: TEAMS.arsenal, away: TEAMS.chelsea, date: "2026-12-18T20:00:00+00:00" });
    const { fetchImpl } = stubFetch(() => json(envelope([item])));
    const client = createApiFootballClient({ baseUrl: "https://v3.football.api-sports.io", apiKey: KEY, fetchImpl });

    const result = await client.get("/fixtures", { next: "10" });

    expect(result).toEqual({ ok: true, data: [item] });
  });

  it("surfaces errors returned with HTTP 200", async () => {
    const { fetchImpl } = stubFetch(() => json(envelope([], { plan: "Free plans do not have access to the Next parameter." })));
    const client = createApiFootballClient({ baseUrl: "https://v3.football.api-sports.io", apiKey: KEY, fetchImpl });

    const result = await client.get("/fixtures", { next: "10" });

    expect(result.ok).toBe(false);
    expect(!result.ok && result.error.code).toBe("PLAN_RESTRICTED");
  });

  it("reports non-JSON bodies and network failures as UPSTREAM_ERROR", async () => {
    const html = stubFetch(() => new Response("<html>bad gateway</html>", { status: 502 }));
    const down = stubFetch(() => {
      throw new TypeError("fetch failed");
    });

    for (const { fetchImpl } of [html, down]) {
      const client = createApiFootballClient({ baseUrl: "https://v3.football.api-sports.io", apiKey: KEY, fetchImpl });
      const result = await client.get("/fixtures", { live: "all" });
      expect(!result.ok && result.error.code).toBe("UPSTREAM_ERROR");
    }
  });

  it("reports aborted requests as UPSTREAM_TIMEOUT", async () => {
    const { fetchImpl } = stubFetch(() => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    const client = createApiFootballClient({ baseUrl: "https://v3.football.api-sports.io", apiKey: KEY, fetchImpl });

    const result = await client.get("/fixtures", { live: "all" });

    expect(!result.ok && result.error.code).toBe("UPSTREAM_TIMEOUT");
  });

  it("never puts the key into the error it returns", async () => {
    const { fetchImpl } = stubFetch(() => json({ errors: { token: `Invalid API key ${KEY}` }, response: [] }, 403));
    const client = createApiFootballClient({ baseUrl: "https://v3.football.api-sports.io", apiKey: KEY, fetchImpl });

    const result = await client.get("/fixtures", { live: "all" });

    expect(JSON.stringify(result)).not.toContain(KEY);
  });
});
