import type {
  FootballMatch,
  LineupPlayer,
  MatchDetail,
  MatchEvent,
  MatchEventType,
  MatchStat,
  MatchStatus,
  TeamInfo,
  TeamLineup,
} from "@/types/football";

import { isInPlay } from "./status";
import type { ApiEvent, ApiFixture, ApiLineup, ApiLineupPlayer, ApiTeam, ApiTeamStatistics } from "./upstream-types";

const STATUS_BY_CODE: Record<string, MatchStatus> = {
  "1H": "LIVE",
  "2H": "LIVE",
  ET: "LIVE",
  P: "LIVE",
  BT: "LIVE",
  LIVE: "LIVE",
  HT: "HT",
  FT: "FT",
  AET: "FT",
  PEN: "FT",
  // Awarded and walkover results are final; without these they would show as upcoming with "VS".
  AWD: "FT",
  WO: "FT",
  PST: "POSTPONED",
  CANC: "POSTPONED",
  ABD: "POSTPONED",
  SUSP: "POSTPONED",
  INT: "POSTPONED",
  NS: "UPCOMING",
  TBD: "UPCOMING",
};

/**
 * Collapses an API-Football short status code onto the five UI states.
 * Unknown codes read as UPCOMING, which shows kickoff time rather than a score that may not exist.
 */
export function mapStatus(short: string | null | undefined): MatchStatus {
  return (short && STATUS_BY_CODE[short]) || "UPCOMING";
}

const CLUB_FORM_TOKENS = new Set(["FC", "CF", "AFC", "SC", "SSC", "AC", "AS", "FK", "SK", "SV", "CD", "1."]);

/**
 * Display name for tight spaces. Upstream only sends the full name, so this strips
 * leading/trailing club-form tokens ("SSC Napoli" → "Napoli") and keeps the rest verbatim.
 */
export function shortTeamName(name: string): string {
  const words = name.trim().split(/\s+/);
  let start = 0;
  let end = words.length;
  while (start < end && CLUB_FORM_TOKENS.has(words[start])) start += 1;
  while (end > start && CLUB_FORM_TOKENS.has(words[end - 1])) end -= 1;
  const short = words.slice(start, end).join(" ");
  return short || name;
}

function mapTeam(team: ApiTeam): TeamInfo {
  return {
    id: team.id,
    name: team.name,
    shortName: shortTeamName(team.name),
    emblemUrl: team.logo || null,
  };
}

/** Maps one `/fixtures` item to the carousel's match shape. */
export function mapFixture(item: ApiFixture): FootballMatch {
  return {
    id: item.fixture.id,
    league: item.league.name,
    leagueLogoUrl: item.league.logo || null,
    round: item.league.round ?? null,
    venue: item.fixture.venue?.name ?? null,
    kickoffIso: item.fixture.date,
    status: mapStatus(item.fixture.status.short),
    minute: item.fixture.status.elapsed ?? null,
    homeTeam: mapTeam(item.teams.home),
    awayTeam: mapTeam(item.teams.away),
    score: { home: item.goals.home ?? null, away: item.goals.away ?? null },
  };
}

/** Concatenates fixture lists, dropping repeats by fixture id; the earliest list's copy wins. */
export function mergeFixtures(...lists: ApiFixture[][]): ApiFixture[] {
  const byId = new Map<number, ApiFixture>();
  for (const list of lists) {
    for (const item of list) {
      if (!byId.has(item.fixture.id)) byId.set(item.fixture.id, item);
    }
  }
  return [...byId.values()];
}

/**
 * Sorts fixtures (in play first, then by priority-league order, then soonest kickoff) and caps the list.
 * @param priorityLeagueIds league ids in the order they should rank; unlisted leagues rank after all of them
 */
export function selectMatches(fixtures: ApiFixture[], priorityLeagueIds: readonly number[], limit = 12): FootballMatch[] {
  const rankOf = new Map(priorityLeagueIds.map((id, index) => [id, index]));
  const ranked = fixtures.map((item) => {
    const match = mapFixture(item);
    const kickoff = Date.parse(match.kickoffIso);
    return {
      match,
      live: isInPlay(match.status) ? 0 : 1,
      priority: rankOf.get(item.league.id) ?? priorityLeagueIds.length,
      kickoff: Number.isFinite(kickoff) ? kickoff : Number.POSITIVE_INFINITY,
    };
  });
  ranked.sort((a, b) => a.live - b.live || a.priority - b.priority || a.kickoff - b.kickoff || a.match.id - b.match.id);
  return ranked.slice(0, limit).map((r) => r.match);
}

function mapStatistics(entries: ApiTeamStatistics[] | null | undefined, homeId: number, awayId: number): MatchStat[] {
  if (!entries?.length) return [];
  const valuesFor = (teamId: number) =>
    new Map((entries.find((e) => e.team.id === teamId)?.statistics ?? []).map((s) => [s.type, s.value ?? null]));
  const home = valuesFor(homeId);
  const away = valuesFor(awayId);
  const types = [...new Set([...home.keys(), ...away.keys()])];
  return types.map((type) => ({ type, home: home.get(type) ?? null, away: away.get(type) ?? null }));
}

function mapLineupPlayer({ player }: ApiLineupPlayer): LineupPlayer {
  return {
    id: player.id ?? null,
    name: player.name,
    number: player.number ?? null,
    position: player.pos ?? null,
    grid: player.grid ?? null,
  };
}

function mapLineup(entries: ApiLineup[] | null | undefined, teamId: number): TeamLineup | null {
  const entry = entries?.find((l) => l.team.id === teamId);
  // Upstream can list a team before the XI is announced; an empty XI means "not published".
  if (!entry?.startXI?.length) return null;
  return {
    teamId,
    formation: entry.formation ?? null,
    coach: entry.coach?.name ?? null,
    startXI: entry.startXI.map(mapLineupPlayer),
    substitutes: (entry.substitutes ?? []).map(mapLineupPlayer),
  };
}

function eventType(event: ApiEvent): MatchEventType {
  const type = event.type.toLowerCase();
  const detail = (event.detail ?? "").toLowerCase();
  if (type === "goal") {
    if (detail.includes("own")) return "OWN_GOAL";
    if (detail.includes("missed")) return "MISSED_PENALTY";
    if (detail.includes("penalty")) return "PENALTY_GOAL";
    return "GOAL";
  }
  if (type === "card") {
    if (detail.includes("second")) return "SECOND_YELLOW";
    if (detail.includes("red")) return "RED_CARD";
    return "YELLOW_CARD";
  }
  if (type === "subst") return "SUBSTITUTION";
  if (type === "var") return "VAR";
  return "OTHER";
}

/**
 * Orders `player`/`assist` of a substitution as [on, off].
 * API-Football does not reliably say which field is which, so track who is on the pitch from the
 * starting XI: the one already on is going off. Without lineup data (or when both or neither are
 * on), fall back to player = on, assist = off.
 */
function substitutionPair(event: ApiEvent, onPitch: Set<number> | undefined): [ApiEvent["player"], ApiEvent["assist"]] {
  const a = event.player;
  const b = event.assist;
  const aOn = a?.id != null && onPitch?.has(a.id);
  const bOn = b?.id != null && onPitch?.has(b.id);
  const [on, off] = aOn && !bOn ? [b, a] : [a, b];
  if (onPitch) {
    if (off?.id != null) onPitch.delete(off.id);
    if (on?.id != null) onPitch.add(on.id);
  }
  return [on, off];
}

function mapEvents(item: ApiFixture, home: TeamLineup | null, away: TeamLineup | null): MatchEvent[] {
  const homeId = item.teams.home.id;
  const onPitch = new Map<"home" | "away", Set<number>>();
  for (const [side, lineup] of [["home", home], ["away", away]] as const) {
    if (lineup) onPitch.set(side, new Set(lineup.startXI.flatMap((p) => (p.id == null ? [] : [p.id]))));
  }

  // Stable sort: same-minute events keep upstream order, which is chronological.
  const ordered = [...(item.events ?? [])].sort(
    (x, y) => (x.time.elapsed ?? 0) - (y.time.elapsed ?? 0) || (x.time.extra ?? 0) - (y.time.extra ?? 0),
  );

  return ordered.map((event, index) => {
    const side = event.team.id === homeId ? "home" : "away";
    const type = eventType(event);
    let player = event.player?.name ?? null;
    let assist = type === "GOAL" || type === "PENALTY_GOAL" ? (event.assist?.name ?? null) : null;
    let playerOut: string | null = null;
    if (type === "SUBSTITUTION") {
      const [on, off] = substitutionPair(event, onPitch.get(side));
      player = on?.name ?? null;
      playerOut = off?.name ?? null;
      assist = null;
    }
    return {
      id: `${index}-${event.time.elapsed ?? "x"}-${side}-${type}`,
      minute: event.time.elapsed ?? null,
      extraMinute: event.time.extra ?? null,
      side,
      type,
      player,
      assist,
      playerOut,
      detail: event.detail ?? null,
    };
  });
}

/** Maps a `/fixtures?id=` item (events, lineups and statistics in one payload) to the detail sheet's shape. */
export function mapFixtureDetail(item: ApiFixture): MatchDetail {
  const match = mapFixture(item);
  const home = mapLineup(item.lineups, match.homeTeam.id);
  const away = mapLineup(item.lineups, match.awayTeam.id);
  return {
    ...match,
    referee: item.fixture.referee || null,
    statistics: mapStatistics(item.statistics, match.homeTeam.id, match.awayTeam.id),
    events: mapEvents(item, home, away),
    lineups: { home, away },
  };
}
