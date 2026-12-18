import { describe, expect, it } from "vitest";

import { mapFixtureDetail } from "@/lib/football/map";

import { event, fixture, LEAGUES, lineup, lineupPlayer, teamStats, TEAMS } from "./stubs";

function baseFixture() {
  return fixture({
    id: 1_402_317,
    league: LEAGUES.premierLeague,
    home: TEAMS.arsenal,
    away: TEAMS.chelsea,
    date: "2026-12-18T20:00:00+00:00",
    short: "2H",
    elapsed: 78,
    goals: [2, 1],
    referee: "Michael Oliver, England",
  });
}

const arsenalXI = [
  lineupPlayer(1001, "D. Raya", 22, "G", "1:1"),
  lineupPlayer(1002, "B. White", 4, "D", "2:4"),
  lineupPlayer(1003, "W. Saliba", 2, "D", "2:3"),
  lineupPlayer(1004, "Gabriel", 6, "D", "2:2"),
  lineupPlayer(1005, "J. Timber", 12, "D", "2:1"),
  lineupPlayer(1006, "M. Ødegaard", 8, "M", "3:3"),
  lineupPlayer(1007, "D. Rice", 41, "M", "3:2"),
  lineupPlayer(1008, "M. Merino", 23, "M", "3:1"),
  lineupPlayer(1009, "B. Saka", 7, "F", "4:3"),
  lineupPlayer(1010, "K. Havertz", 29, "F", "4:2"),
  lineupPlayer(1011, "G. Martinelli", 11, "F", "4:1"),
];
const arsenalBench = [
  lineupPlayer(1012, "L. Trossard", 19, "F"),
  lineupPlayer(1013, "J. Jorginho", 20, "M"),
  lineupPlayer(1014, "E. Nwaneri", 53, "M"),
];

const chelseaXI = Array.from({ length: 11 }, (_, i) => lineupPlayer(2001 + i, `Chelsea Player ${i + 1}`, i + 1, i === 0 ? "G" : "M"));
const chelseaBench = [lineupPlayer(2012, "Chelsea Sub 1", 14, "F")];

describe("mapFixtureDetail", () => {
  it("adds referee and pairs statistics by team id, keeping raw values", () => {
    const item = baseFixture();
    // Away first on purpose: pairing must use team ids, not array order.
    item.statistics = [
      teamStats(TEAMS.chelsea, [["Shots on Goal", 3], ["Ball Possession", "46%"], ["Red Cards", null]]),
      teamStats(TEAMS.arsenal, [["Shots on Goal", 6], ["Ball Possession", "54%"], ["Red Cards", null], ["expected_goals", "1.84"]]),
    ];

    const detail = mapFixtureDetail(item);

    expect(detail.referee).toBe("Michael Oliver, England");
    expect(detail.statistics).toEqual([
      { type: "Shots on Goal", home: 6, away: 3 },
      { type: "Ball Possession", home: "54%", away: "46%" },
      { type: "Red Cards", home: null, away: null },
      { type: "expected_goals", home: "1.84", away: null },
    ]);
  });

  it("returns empty arrays and null lineups when nothing is published", () => {
    const item = baseFixture();
    item.fixture.referee = null;

    const detail = mapFixtureDetail(item);

    expect(detail.referee).toBeNull();
    expect(detail.statistics).toEqual([]);
    expect(detail.events).toEqual([]);
    expect(detail.lineups).toEqual({ home: null, away: null });
  });

  it("treats a lineup with an empty starting XI as unpublished", () => {
    const item = baseFixture();
    item.lineups = [lineup(TEAMS.arsenal, "4-3-3", "Mikel Arteta", [], [])];

    expect(mapFixtureDetail(item).lineups.home).toBeNull();
  });

  it("maps lineups with formation, coach, XI and bench per side", () => {
    const item = baseFixture();
    item.lineups = [
      lineup(TEAMS.chelsea, "4-2-3-1", "Enzo Maresca", chelseaXI, chelseaBench),
      lineup(TEAMS.arsenal, "4-3-3", "Mikel Arteta", arsenalXI, arsenalBench),
    ];

    const { home, away } = mapFixtureDetail(item).lineups;

    expect(home?.teamId).toBe(42);
    expect(home?.formation).toBe("4-3-3");
    expect(home?.coach).toBe("Mikel Arteta");
    expect(home?.startXI).toHaveLength(11);
    expect(home?.startXI[0]).toEqual({ id: 1001, name: "D. Raya", number: 22, position: "G", grid: "1:1" });
    expect(home?.substitutes.map((p) => p.name)).toEqual(["L. Trossard", "J. Jorginho", "E. Nwaneri"]);
    expect(away?.teamId).toBe(49);
    expect(away?.formation).toBe("4-2-3-1");
  });

  it("classifies events, assigns sides and sorts by minute", () => {
    const item = baseFixture();
    item.events = [
      event(TEAMS.chelsea, 52, "Card", "Yellow Card", [2005, "Chelsea Player 5"]),
      event(TEAMS.arsenal, 12, "Goal", "Normal Goal", [1009, "B. Saka"], [1006, "M. Ødegaard"]),
      event(TEAMS.chelsea, 45, "Goal", "Penalty", [2010, "Chelsea Player 10"], null, 2),
      event(TEAMS.arsenal, 61, "Goal", "Own Goal", [2003, "Chelsea Player 3"]),
      event(TEAMS.chelsea, 70, "Goal", "Missed Penalty", [2010, "Chelsea Player 10"]),
      event(TEAMS.chelsea, 74, "Card", "Second Yellow card", [2005, "Chelsea Player 5"]),
      event(TEAMS.arsenal, 76, "Card", "Red Card", [1004, "Gabriel"]),
      event(TEAMS.arsenal, 77, "Var", "Goal cancelled", [1010, "K. Havertz"]),
    ];

    const events = mapFixtureDetail(item).events;

    expect(events.map((e) => [e.minute, e.extraMinute, e.side, e.type])).toEqual([
      [12, null, "home", "GOAL"],
      [45, 2, "away", "PENALTY_GOAL"],
      [52, null, "away", "YELLOW_CARD"],
      [61, null, "home", "OWN_GOAL"],
      [70, null, "away", "MISSED_PENALTY"],
      [74, null, "away", "SECOND_YELLOW"],
      [76, null, "home", "RED_CARD"],
      [77, null, "home", "VAR"],
    ]);
    expect(events[0]).toMatchObject({ player: "B. Saka", assist: "M. Ødegaard", playerOut: null, detail: "Normal Goal" });
    expect(new Set(events.map((e) => e.id)).size).toBe(events.length);
  });

  it("infers substitution direction from who is on the pitch, in either field order", () => {
    const item = baseFixture();
    item.lineups = [
      lineup(TEAMS.arsenal, "4-3-3", "Mikel Arteta", arsenalXI, arsenalBench),
      lineup(TEAMS.chelsea, "4-2-3-1", "Enzo Maresca", chelseaXI, chelseaBench),
    ];
    item.events = [
      // player = off, assist = on
      event(TEAMS.arsenal, 63, "subst", "Substitution 1", [1011, "G. Martinelli"], [1012, "L. Trossard"]),
      // player = on, assist = off
      event(TEAMS.arsenal, 70, "subst", "Substitution 2", [1013, "J. Jorginho"], [1008, "M. Merino"]),
      // Trossard came on at 63', so here he is the one going off.
      event(TEAMS.arsenal, 88, "subst", "Substitution 3", [1012, "L. Trossard"], [1014, "E. Nwaneri"]),
    ];

    const subs = mapFixtureDetail(item).events.map((e) => [e.type, e.player, e.playerOut, e.assist]);

    expect(subs).toEqual([
      ["SUBSTITUTION", "L. Trossard", "G. Martinelli", null],
      ["SUBSTITUTION", "J. Jorginho", "M. Merino", null],
      ["SUBSTITUTION", "E. Nwaneri", "L. Trossard", null],
    ]);
  });

  it("falls back to player = on, assist = off when lineups are missing", () => {
    const item = baseFixture();
    item.events = [event(TEAMS.chelsea, 58, "subst", "Substitution 1", [2012, "Chelsea Sub 1"], [2011, "Chelsea Player 11"])];

    expect(mapFixtureDetail(item).events[0]).toMatchObject({
      type: "SUBSTITUTION",
      player: "Chelsea Sub 1",
      playerOut: "Chelsea Player 11",
      assist: null,
    });
  });
});
