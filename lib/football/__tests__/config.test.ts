import { describe, expect, it } from "vitest";

import { readFootballConfig } from "@/lib/football/config";

const env = (vars: Record<string, string | undefined>) => vars as NodeJS.ProcessEnv;

describe("readFootballConfig", () => {
  it("is null without a key", () => {
    expect(readFootballConfig(env({}))).toBeNull();
    expect(readFootballConfig(env({ FOOTBALL_API_KEY: "   " }))).toBeNull();
  });

  it("defaults the base URL and parses priority leagues in order", () => {
    expect(readFootballConfig(env({ FOOTBALL_API_KEY: "abc", FOOTBALL_PRIORITY_LEAGUES: "2, 39,140,x,-1,78" }))).toEqual({
      apiKey: "abc",
      baseUrl: "https://v3.football.api-sports.io",
      priorityLeagueIds: [2, 39, 140, 78],
    });
  });

  it("strips a trailing slash from the base URL", () => {
    expect(readFootballConfig(env({ FOOTBALL_API_KEY: "abc", FOOTBALL_API_BASE_URL: "https://v3.football.api-sports.io/" }))?.baseUrl).toBe(
      "https://v3.football.api-sports.io",
    );
  });

  it("refuses plain http except for a local stub", () => {
    expect(readFootballConfig(env({ FOOTBALL_API_KEY: "abc", FOOTBALL_API_BASE_URL: "http://v3.football.api-sports.io" }))).toBeNull();
    expect(readFootballConfig(env({ FOOTBALL_API_KEY: "abc", FOOTBALL_API_BASE_URL: "http://127.0.0.1:4010" }))?.baseUrl).toBe("http://127.0.0.1:4010");
    expect(readFootballConfig(env({ FOOTBALL_API_KEY: "abc", FOOTBALL_API_BASE_URL: "not a url" }))).toBeNull();
  });
});
