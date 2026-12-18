import "server-only";

import type { MatchDetailResponse, MatchesResponse } from "@/types/football";

import { createResultCache } from "./cache";
import { createApiFootballClient, type ApiFootballClient, type UpstreamResult } from "./client";
import { readFootballConfig, type FootballConfig } from "./config";
import type { FootballError } from "./errors";
import { mapFixtureDetail, mergeFixtures, selectMatches } from "./map";
import type { ApiFixture } from "./upstream-types";

export type ServiceResult<T> = { ok: true; data: T; expiresAt: number } | { ok: false; error: FootballError };

export interface FootballService {
  getMatches(): Promise<ServiceResult<MatchesResponse>>;
  /** @param rawId the `[id]` route segment, validated here */
  getMatchDetail(rawId: string): Promise<ServiceResult<MatchDetailResponse>>;
}

export const MATCHES_TTL_MS = 60_000;
export const DETAIL_TTL_MS = 40_000;
export const MATCH_LIMIT = 12;
/** A plan restriction won't lift mid-day, so skip the doomed call instead of spending quota on it. */
const PLAN_MEMO_MS = 6 * 60 * 60 * 1000;
const MAX_RATE_LIMIT_HOLD_MS = 120_000;

type Outcome<T> = { ok: true; data: T } | { ok: false; error: FootballError };

/** How long to hold a failure so polling clients don't keep hitting a provider that already said no. */
function holdFor(error: FootballError): number {
  switch (error.code) {
    case "RATE_LIMITED":
      return Math.min((error.retryAfterSeconds ?? 60) * 1000, MAX_RATE_LIMIT_HOLD_MS);
    case "QUOTA_EXCEEDED":
    case "PLAN_RESTRICTED":
      return 600_000;
    case "NOT_FOUND":
      return DETAIL_TTL_MS;
    default:
      return 0;
  }
}

/** Accepts 1–10 digit ids without a leading zero; anything else never reaches upstream. */
function parseFixtureId(raw: string): number | null {
  return /^[1-9]\d{0,9}$/.test(raw) ? Number(raw) : null;
}

interface ServiceDeps {
  config: FootballConfig;
  client: ApiFootballClient;
  now?: () => number;
}

/**
 * Builds the match data service around one API-Football client.
 * Exported for tests; routes use the env-configured singleton below.
 */
export function createFootballService({ config, client, now = Date.now }: ServiceDeps): FootballService {
  const matchesCache = createResultCache<Outcome<MatchesResponse>>({ now, maxEntries: 1 });
  const detailCache = createResultCache<Outcome<MatchDetailResponse>>({ now, maxEntries: 100 });
  let nextBlockedUntil = 0;
  let dateBlockedUntil = 0;

  async function loadUpcoming(): Promise<UpstreamResult<ApiFixture>> {
    const startedAt = now();
    if (startedAt >= nextBlockedUntil) {
      const next = await client.get<ApiFixture>("/fixtures", { next: "10" });
      if (next.ok || next.error.code !== "PLAN_RESTRICTED") return next;
      nextBlockedUntil = startedAt + PLAN_MEMO_MS;
    }
    if (startedAt >= dateBlockedUntil) {
      const today = new Date(startedAt).toISOString().slice(0, 10);
      const byDate = await client.get<ApiFixture>("/fixtures", { date: today });
      if (byDate.ok || byDate.error.code !== "PLAN_RESTRICTED") return byDate;
      dateBlockedUntil = startedAt + PLAN_MEMO_MS;
      return byDate;
    }
    return { ok: false, error: { code: "PLAN_RESTRICTED", upstreamKeys: [] } };
  }

  async function loadMatches(): Promise<{ result: Outcome<MatchesResponse>; ttlMs: number }> {
    const sources = await Promise.all([client.get<ApiFixture>("/fixtures", { live: "all" }), loadUpcoming()]);

    // A transient failure fails the whole response: a half list would make matches vanish and
    // reappear between polls, while an error lets clients keep showing their last full list.
    const blocking = sources.find((s) => !s.ok && s.error.code !== "PLAN_RESTRICTED");
    if (blocking && !blocking.ok) return { result: blocking, ttlMs: holdFor(blocking.error) };

    const usable = sources.flatMap((s) => (s.ok ? [s.data] : []));
    if (usable.length === 0) {
      const error = sources[0].ok ? { code: "PLAN_RESTRICTED" as const, upstreamKeys: [] } : sources[0].error;
      return { result: { ok: false, error }, ttlMs: holdFor(error) };
    }

    const matches = selectMatches(mergeFixtures(...usable), config.priorityLeagueIds, MATCH_LIMIT);
    return { result: { ok: true, data: { matches, updatedAt: new Date(now()).toISOString() } }, ttlMs: MATCHES_TTL_MS };
  }

  return {
    async getMatches() {
      const entry = await matchesCache.get("matches", loadMatches);
      return entry.result.ok ? { ok: true, data: entry.result.data, expiresAt: entry.expiresAt } : entry.result;
    },

    async getMatchDetail(rawId) {
      const id = parseFixtureId(rawId);
      if (id === null) return { ok: false, error: { code: "BAD_REQUEST", upstreamKeys: [] } };

      const entry = await detailCache.get(String(id), async () => {
        const res = await client.get<ApiFixture>("/fixtures", { id: String(id) });
        if (!res.ok) return { result: res, ttlMs: holdFor(res.error) };
        const item = res.data.find((f) => f.fixture?.id === id);
        if (!item) {
          const error: FootballError = { code: "NOT_FOUND", upstreamKeys: [] };
          return { result: { ok: false, error }, ttlMs: holdFor(error) };
        }
        const data = { detail: mapFixtureDetail(item), updatedAt: new Date(now()).toISOString() };
        return { result: { ok: true, data }, ttlMs: DETAIL_TTL_MS };
      });
      return entry.result.ok ? { ok: true, data: entry.result.data, expiresAt: entry.expiresAt } : entry.result;
    },
  };
}

let singleton: FootballService | null = null;

function defaultService(): FootballService | ServiceResult<never> {
  if (singleton) return singleton;
  const config = readFootballConfig();
  if (!config) {
    console.warn("[football] FOOTBALL_API_KEY is missing or FOOTBALL_API_BASE_URL is invalid");
    return { ok: false, error: { code: "NOT_CONFIGURED", upstreamKeys: [] } };
  }
  singleton = createFootballService({ config, client: createApiFootballClient(config) });
  return singleton;
}

/** Live and upcoming matches for the carousel, cached for 60 s per server instance. */
export async function getMatches(): Promise<ServiceResult<MatchesResponse>> {
  const service = defaultService();
  return "getMatches" in service ? service.getMatches() : service;
}

/** One match with events, lineups and statistics, cached for 40 s per id. */
export async function getMatchDetail(rawId: string): Promise<ServiceResult<MatchDetailResponse>> {
  const service = defaultService();
  return "getMatchDetail" in service ? service.getMatchDetail(rawId) : service;
}
