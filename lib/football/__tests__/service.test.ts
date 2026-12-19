import { describe, expect, it } from "vitest";

import type { ApiFootballClient, UpstreamResult } from "@/lib/football/client";
import type { FootballError } from "@/lib/football/errors";
import { createFootballService } from "@/lib/football/service";
import type { ApiFixture } from "@/lib/football/upstream-types";

import { event, fixture, LEAGUES, TEAMS } from "./stubs";

const NOW = Date.parse("2026-12-18T19:30:00Z");
const config = { baseUrl: "https://v3.football.api-sports.io", apiKey: "k", priorityLeagueIds: [2, 39] };

type Route = (params: Record<string, string>) => UpstreamResult<ApiFixture> | Promise<UpstreamResult<ApiFixture>>;

function fakeClient(route: Route) {
  const calls: Record<string, string>[] = [];
  const client: ApiFootballClient = {
    async get<T>(_path: "/fixtures", params: Record<string, string>) {
      calls.push(params);
      return (await route(params)) as UpstreamResult<T>;
    },
  };
  return { calls, client };
}

const ok = (data: ApiFixture[]): UpstreamResult<ApiFixture> => ({ ok: true, data });
const fail = (error: FootballError): UpstreamResult<ApiFixture> => ({ ok: false, error });
const key = (p: Record<string, string>) => Object.entries(p).map(([k, v]) => `${k}=${v}`).join("&");

const liveArsenal = fixture({ id: 11, league: LEAGUES.premierLeague, home: TEAMS.arsenal, away: TEAMS.chelsea, date: "2026-12-18T19:00:00+00:00", short: "1H", elapsed: 31, goals: [1, 0] });
const upcomingClasico = fixture({ id: 12, league: LEAGUES.laLiga, home: TEAMS.realMadrid, away: TEAMS.barcelona, date: "2026-12-18T21:00:00+00:00" });
const upcomingCopyOfLive = fixture({ id: 11, league: LEAGUES.premierLeague, home: TEAMS.arsenal, away: TEAMS.chelsea, date: "2026-12-18T19:00:00+00:00" });

describe("getMatches", () => {
  it("merges live and next=10, live copy winning, with updatedAt and expiry", async () => {
    const { calls, client } = fakeClient((p) => (p.live ? ok([liveArsenal]) : ok([upcomingCopyOfLive, upcomingClasico])));
    const service = createFootballService({ config, client, now: () => NOW });

    const result = await service.getMatches();

    expect(calls.map(key).sort()).toEqual(["live=all", "next=10"]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.matches.map((m) => [m.id, m.status])).toEqual([
      [11, "LIVE"],
      [12, "UPCOMING"],
    ]);
    expect(result.data.updatedAt).toBe("2026-12-18T19:30:00.000Z");
    expect(result.expiresAt).toBe(NOW + 60_000);
  });

  it("falls back to today's date when next=10 is plan-restricted, and remembers it", async () => {
    const { calls, client } = fakeClient((p) => {
      if (p.live) return ok([]);
      if (p.next) return fail({ code: "PLAN_RESTRICTED", upstreamKeys: ["plan"] });
      return ok([upcomingClasico]);
    });
    let now = NOW;
    const service = createFootballService({ config, client, now: () => now });

    const first = await service.getMatches();
    now += 61_000;
    await service.getMatches();

    expect(first.ok && first.data.matches.map((m) => m.id)).toEqual([12]);
    expect(calls.map(key)).toEqual(["live=all", "next=10", "date=2026-12-18", "live=all", "date=2026-12-18"]);
  });

  it("serves live matches alone when the plan blocks every upcoming source", async () => {
    const { client } = fakeClient((p) => (p.live ? ok([liveArsenal]) : fail({ code: "PLAN_RESTRICTED", upstreamKeys: ["plan"] })));
    const service = createFootballService({ config, client, now: () => NOW });

    const result = await service.getMatches();

    expect(result.ok && result.data.matches.map((m) => m.id)).toEqual([11]);
  });

  it("returns zero matches as success", async () => {
    const { client } = fakeClient(() => ok([]));
    const service = createFootballService({ config, client, now: () => NOW });

    const result = await service.getMatches();

    expect(result).toMatchObject({ ok: true, data: { matches: [] } });
  });

  it("fails the whole response on a transient error so clients keep their last list", async () => {
    const { client } = fakeClient((p) => (p.live ? fail({ code: "UPSTREAM_TIMEOUT", upstreamKeys: [] }) : ok([upcomingClasico])));
    const service = createFootballService({ config, client, now: () => NOW });

    const result = await service.getMatches();

    expect(result).toEqual({ ok: false, error: { code: "UPSTREAM_TIMEOUT", upstreamKeys: [] } });
  });

  it("holds a rate-limit error for its retry window instead of calling upstream again", async () => {
    const { calls, client } = fakeClient(() => fail({ code: "RATE_LIMITED", retryAfterSeconds: 30, upstreamKeys: ["rateLimit"] }));
    let now = NOW;
    const service = createFootballService({ config, client, now: () => now });

    await service.getMatches();
    now += 29_000;
    const held = await service.getMatches();
    now += 2_000;
    await service.getMatches();

    expect(held.ok).toBe(false);
    expect(!held.ok && held.error.code).toBe("RATE_LIMITED");
    expect(calls.filter((p) => p.live)).toHaveLength(2);
  });

  it("does not cache other failures", async () => {
    let fails = true;
    const { client } = fakeClient(() => (fails ? fail({ code: "UPSTREAM_ERROR", upstreamKeys: [] }) : ok([liveArsenal])));
    const service = createFootballService({ config, client, now: () => NOW });

    await service.getMatches();
    fails = false;
    const retried = await service.getMatches();

    expect(retried.ok).toBe(true);
  });
});

describe("getMatchDetail", () => {
  it("rejects ids that are not positive integers without calling upstream", async () => {
    const { calls, client } = fakeClient(() => ok([]));
    const service = createFootballService({ config, client, now: () => NOW });

    for (const bad of ["", "0", "-4", "12a", "1&live=all", "01", "12345678901"]) {
      const result = await service.getMatchDetail(bad);
      expect(!result.ok && result.error.code).toBe("BAD_REQUEST");
    }
    expect(calls).toHaveLength(0);
  });

  it("returns NOT_FOUND when upstream has no such fixture", async () => {
    const { client } = fakeClient(() => ok([]));
    const service = createFootballService({ config, client, now: () => NOW });

    const result = await service.getMatchDetail("999");

    expect(!result.ok && result.error.code).toBe("NOT_FOUND");
  });

  it("maps the fixture in one call and caches it for 40 seconds", async () => {
    const item = structuredClone(liveArsenal);
    item.events = [event(TEAMS.arsenal, 24, "Goal", "Normal Goal", [1009, "B. Saka"])];
    const { calls, client } = fakeClient(() => ok([item]));
    let now = NOW;
    const service = createFootballService({ config, client, now: () => now });

    const first = await service.getMatchDetail("11");
    now += 39_000;
    await service.getMatchDetail("11");
    now += 2_000;
    await service.getMatchDetail("11");

    expect(calls.map(key)).toEqual(["id=11", "id=11"]);
    expect(first.ok && first.data.detail.events[0].player).toBe("B. Saka");
    expect(first.ok && first.expiresAt).toBe(NOW + 40_000);
  });
});
