import { describe, expect, it } from "vitest";

import { cachedJson, errorResponse } from "@/lib/football/http";

describe("cachedJson", () => {
  it("lets the CDN keep the body only for the cache entry's remaining life", async () => {
    const now = 1_000_000;
    const response = cachedJson({ matches: [], updatedAt: "2026-12-18T19:30:00.000Z" }, now + 42_400, now);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=43");
    expect(await response.json()).toEqual({ matches: [], updatedAt: "2026-12-18T19:30:00.000Z" });
  });

  it("sends no stale-while-revalidate", () => {
    // Browsers honour it too: a manual refresh inside the window would get the previous answer
    // from the browser cache while the fresh one is fetched in the background.
    expect(cachedJson({}, 61_000, 1_000).headers.get("cache-control")).not.toContain("stale-while-revalidate");
  });

  it("never sends s-maxage below 1", () => {
    expect(cachedJson({}, 999, 1_000).headers.get("cache-control")).toBe("public, max-age=0, s-maxage=1");
  });
});

describe("errorResponse", () => {
  it("maps codes to status, no-store and a fixed message", async () => {
    const response = errorResponse({ code: "UPSTREAM_AUTH", upstreamKeys: ["token"] });

    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toEqual({ error: { code: "UPSTREAM_AUTH", message: expect.any(String) } });
    expect(JSON.stringify(body)).not.toContain("token");
  });

  it("adds Retry-After for rate limits", async () => {
    const response = errorResponse({ code: "RATE_LIMITED", retryAfterSeconds: 60, upstreamKeys: [] });

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("60");
    expect((await response.json()).error.retryAfterSeconds).toBe(60);
  });

  it.each([
    ["NOT_CONFIGURED", 500],
    ["BAD_REQUEST", 400],
    ["NOT_FOUND", 404],
    ["QUOTA_EXCEEDED", 429],
    ["PLAN_RESTRICTED", 502],
    ["UPSTREAM_TIMEOUT", 504],
    ["UPSTREAM_ERROR", 502],
  ] as const)("%s → %i", (code, status) => {
    expect(errorResponse({ code, upstreamKeys: [] }).status).toBe(status);
  });
});
