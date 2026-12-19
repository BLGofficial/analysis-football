import { describe, expect, it } from "vitest";

import { mapFixture, mapStatus, mergeFixtures, selectMatches, shortTeamName } from "@/lib/football/map";

import { fixture, LEAGUES, TEAMS } from "./stubs";

describe("mapStatus", () => {
  it.each([
    ["1H", "LIVE"],
    ["2H", "LIVE"],
    ["ET", "LIVE"],
    ["P", "LIVE"],
    ["BT", "LIVE"],
    ["LIVE", "LIVE"],
    ["HT", "HT"],
    ["FT", "FT"],
    ["AET", "FT"],
    ["PEN", "FT"],
    ["PST", "POSTPONED"],
    ["CANC", "POSTPONED"],
    ["ABD", "POSTPONED"],
    ["SUSP", "POSTPONED"],
    ["INT", "POSTPONED"],
    ["NS", "UPCOMING"],
    ["TBD", "UPCOMING"],
  ])("maps %s to %s", (short, expected) => {
    expect(mapStatus(short)).toBe(expected);
  });

  it("treats awarded and walkover results as finished", () => {
    expect(mapStatus("AWD")).toBe("FT");
    expect(mapStatus("WO")).toBe("FT");
  });

  it("falls back to UPCOMING for unknown or missing codes", () => {
    expect(mapStatus("XYZ")).toBe("UPCOMING");
    expect(mapStatus(undefined)).toBe("UPCOMING");
  });
});

describe("shortTeamName", () => {
  it("drops club-form tokens", () => {
    expect(shortTeamName("SSC Napoli")).toBe("Napoli");
    expect(shortTeamName("AC Milan")).toBe("Milan");
    expect(shortTeamName("1. FC Köln")).toBe("Köln");
    expect(shortTeamName("Arsenal")).toBe("Arsenal");
  });

  it("keeps the name when only tokens remain", () => {
    expect(shortTeamName("FC")).toBe("FC");
  });
});

describe("mapFixture", () => {
  it("maps the v3 fields the carousel needs", () => {
    const item = fixture({
      id: 1_402_317,
      league: LEAGUES.premierLeague,
      home: TEAMS.arsenal,
      away: TEAMS.chelsea,
      date: "2026-12-18T20:00:00+00:00",
      short: "2H",
      elapsed: 67,
      goals: [2, 1],
      round: "Regular Season - 17",
      venue: "Emirates Stadium",
    });

    expect(mapFixture(item)).toEqual({
      id: 1_402_317,
      league: "Premier League",
      leagueLogoUrl: "https://media.api-sports.io/football/leagues/39.png",
      round: "Regular Season - 17",
      venue: "Emirates Stadium",
      kickoffIso: "2026-12-18T20:00:00+00:00",
      status: "LIVE",
      minute: 67,
      homeTeam: {
        id: 42,
        name: "Arsenal",
        shortName: "Arsenal",
        emblemUrl: "https://media.api-sports.io/football/teams/42.png",
      },
      awayTeam: {
        id: 49,
        name: "Chelsea",
        shortName: "Chelsea",
        emblemUrl: "https://media.api-sports.io/football/teams/49.png",
      },
      score: { home: 2, away: 1 },
    });
  });

  it("keeps nulls for an unplayed fixture without a venue", () => {
    const item = fixture({
      id: 1_402_400,
      league: LEAGUES.laLiga,
      home: TEAMS.realMadrid,
      away: TEAMS.barcelona,
      date: "2026-12-20T20:00:00+00:00",
      venue: null,
    });
    item.teams.home.logo = "";

    const match = mapFixture(item);
    expect(match.venue).toBeNull();
    expect(match.minute).toBeNull();
    expect(match.score).toEqual({ home: null, away: null });
    expect(match.homeTeam.emblemUrl).toBeNull();
  });
});

describe("mergeFixtures", () => {
  it("dedupes by fixture id, keeping the first list's copy", () => {
    const live = fixture({ id: 7, league: LEAGUES.premierLeague, home: TEAMS.arsenal, away: TEAMS.chelsea, date: "2026-12-18T20:00:00+00:00", short: "2H", goals: [1, 0] });
    const staleCopy = fixture({ id: 7, league: LEAGUES.premierLeague, home: TEAMS.arsenal, away: TEAMS.chelsea, date: "2026-12-18T20:00:00+00:00", short: "NS" });
    const other = fixture({ id: 8, league: LEAGUES.laLiga, home: TEAMS.realMadrid, away: TEAMS.barcelona, date: "2026-12-19T20:00:00+00:00" });

    const merged = mergeFixtures([live], [staleCopy, other]);

    expect(merged.map((f) => f.fixture.id)).toEqual([7, 8]);
    expect(merged[0].fixture.status.short).toBe("2H");
  });
});

describe("selectMatches", () => {
  const at = (h: number) => `2026-12-18T${String(h).padStart(2, "0")}:00:00+00:00`;

  it("orders live first, then priority leagues, then soonest kickoff, capped", () => {
    const fixtures = [
      fixture({ id: 1, league: LEAGUES.eredivisie, home: TEAMS.ajax, away: TEAMS.psv, date: at(14) }),
      fixture({ id: 2, league: LEAGUES.premierLeague, home: TEAMS.arsenal, away: TEAMS.chelsea, date: at(21) }),
      fixture({ id: 3, league: LEAGUES.eredivisie, home: TEAMS.psv, away: TEAMS.ajax, date: at(12), short: "HT" }),
      fixture({ id: 4, league: LEAGUES.championsLeague, home: TEAMS.bayern, away: TEAMS.psg, date: at(20) }),
      fixture({ id: 5, league: LEAGUES.premierLeague, home: TEAMS.liverpool, away: TEAMS.manCity, date: at(19), short: "1H" }),
      fixture({ id: 6, league: LEAGUES.premierLeague, home: TEAMS.manCity, away: TEAMS.liverpool, date: at(16) }),
    ];

    const ids = selectMatches(fixtures, [2, 39], 5).map((m) => m.id);

    // Live: 5 (priority 39) before 3 (no priority). Then UCL (rank 0), then PL by kickoff, then the rest; cap drops 1.
    expect(ids).toEqual([5, 3, 4, 6, 2]);
  });

  it("caps at 12 by default", () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      fixture({ id: 100 + i, league: LEAGUES.serieA, home: TEAMS.milan, away: TEAMS.napoli, date: at(10 + (i % 10)) }),
    );
    expect(selectMatches(many, [])).toHaveLength(12);
  });
});
