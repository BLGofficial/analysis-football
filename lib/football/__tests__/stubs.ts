/**
 * STUB DATA for unit tests. Shapes mirror API-Football v3 `/fixtures` responses.
 * League and team ids, names and logo URLs are real API-Football values;
 * fixture ids, dates, scores and player names are illustrative.
 */
import type {
  ApiEnvelope,
  ApiEvent,
  ApiFixture,
  ApiLineup,
  ApiTeamStatistics,
} from "@/lib/football/upstream-types";

const media = (kind: "leagues" | "teams", id: number) =>
  `https://media.api-sports.io/football/${kind}/${id}.png`;

export const LEAGUES = {
  championsLeague: { id: 2, name: "UEFA Champions League", country: "World" },
  premierLeague: { id: 39, name: "Premier League", country: "England" },
  laLiga: { id: 140, name: "La Liga", country: "Spain" },
  bundesliga: { id: 78, name: "Bundesliga", country: "Germany" },
  serieA: { id: 135, name: "Serie A", country: "Italy" },
  ligue1: { id: 61, name: "Ligue 1", country: "France" },
  eredivisie: { id: 88, name: "Eredivisie", country: "Netherlands" },
} as const;

export const TEAMS = {
  arsenal: { id: 42, name: "Arsenal" },
  chelsea: { id: 49, name: "Chelsea" },
  liverpool: { id: 40, name: "Liverpool" },
  manCity: { id: 50, name: "Manchester City" },
  realMadrid: { id: 541, name: "Real Madrid" },
  barcelona: { id: 529, name: "Barcelona" },
  bayern: { id: 157, name: "Bayern München" },
  dortmund: { id: 165, name: "Borussia Dortmund" },
  milan: { id: 489, name: "AC Milan" },
  napoli: { id: 492, name: "SSC Napoli" },
  psg: { id: 85, name: "Paris Saint Germain" },
  ajax: { id: 194, name: "Ajax" },
  psv: { id: 197, name: "PSV Eindhoven" },
} as const;

type League = (typeof LEAGUES)[keyof typeof LEAGUES];
type Team = (typeof TEAMS)[keyof typeof TEAMS];

export interface FixtureOptions {
  id: number;
  league: League;
  home: Team;
  away: Team;
  date: string;
  short?: string;
  elapsed?: number | null;
  goals?: [number | null, number | null];
  round?: string;
  venue?: string | null;
  referee?: string | null;
}

/** Builds one `/fixtures` item the way API-Football returns it. */
export function fixture(o: FixtureOptions): ApiFixture {
  const short = o.short ?? "NS";
  const started = !["NS", "TBD", "PST", "CANC"].includes(short);
  return {
    fixture: {
      id: o.id,
      referee: o.referee ?? null,
      timezone: "UTC",
      date: o.date,
      timestamp: Math.floor(Date.parse(o.date) / 1000),
      periods: { first: null, second: null },
      venue: o.venue === null ? { id: null, name: null, city: null } : { id: 494, name: o.venue ?? "Emirates Stadium", city: "London" },
      status: {
        long: short === "NS" ? "Not Started" : short,
        short,
        elapsed: o.elapsed ?? (started ? 45 : null),
        extra: null,
      },
    },
    league: {
      id: o.league.id,
      name: o.league.name,
      country: o.league.country,
      logo: media("leagues", o.league.id),
      flag: null,
      season: 2026,
      round: o.round ?? "Regular Season - 17",
    },
    teams: {
      home: { id: o.home.id, name: o.home.name, logo: media("teams", o.home.id), winner: null },
      away: { id: o.away.id, name: o.away.name, logo: media("teams", o.away.id), winner: null },
    },
    goals: { home: o.goals?.[0] ?? (started ? 0 : null), away: o.goals?.[1] ?? (started ? 0 : null) },
    score: {
      halftime: { home: null, away: null },
      fulltime: { home: null, away: null },
      extratime: { home: null, away: null },
      penalty: { home: null, away: null },
    },
  };
}

/** Wraps items in the v3 envelope; successful responses carry `errors: []`. */
export function envelope<T>(response: T[], errors: ApiEnvelope<T>["errors"] = []): ApiEnvelope<T> {
  return {
    get: "fixtures",
    parameters: {},
    errors,
    results: response.length,
    paging: { current: 1, total: 1 },
    response,
  };
}

export function lineupPlayer(id: number, name: string, number: number, pos: string, grid: string | null = null) {
  return { player: { id, name, number, pos, grid } };
}

export function lineup(team: Team, formation: string, coach: string, startXI: ApiLineup["startXI"], substitutes: ApiLineup["substitutes"]): ApiLineup {
  return {
    team: { id: team.id, name: team.name, logo: media("teams", team.id) },
    coach: { id: 1, name: coach, photo: null },
    formation,
    startXI,
    substitutes,
  };
}

export function event(
  team: Team,
  elapsed: number,
  type: string,
  detail: string,
  player: [number, string] | null,
  assist: [number, string] | null = null,
  extra: number | null = null,
): ApiEvent {
  return {
    time: { elapsed, extra },
    team: { id: team.id, name: team.name, logo: media("teams", team.id) },
    player: player ? { id: player[0], name: player[1] } : { id: null, name: null },
    assist: assist ? { id: assist[0], name: assist[1] } : { id: null, name: null },
    type,
    detail,
    comments: null,
  };
}

export function teamStats(team: Team, stats: [string, number | string | null][]): ApiTeamStatistics {
  return {
    team: { id: team.id, name: team.name, logo: media("teams", team.id) },
    statistics: stats.map(([type, value]) => ({ type, value })),
  };
}
