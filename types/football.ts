/**
 * Shapes shared by the API routes and the UI. Nothing here is secret: these are what
 * `/api/matches` and `/api/matches/[id]` send to the browser.
 */

/** API-Football's short status codes collapse onto these five states. */
export type MatchStatus = "UPCOMING" | "LIVE" | "HT" | "FT" | "POSTPONED";

export interface TeamInfo {
  id: number;
  name: string;
  /** API-Football has no short name; this drops club-form tokens such as "FC" or "SSC". */
  shortName: string;
  emblemUrl: string | null;
}

export interface MatchScore {
  home: number | null;
  away: number | null;
}

export interface FootballMatch {
  id: number;
  league: string;
  leagueLogoUrl: string | null;
  round: string | null;
  venue: string | null;
  kickoffIso: string;
  status: MatchStatus;
  /** Elapsed minutes while in play, null before kickoff. */
  minute: number | null;
  homeTeam: TeamInfo;
  awayTeam: TeamInfo;
  score: MatchScore;
}

/** Raw stat value as upstream sends it: a count, a string such as "54%" or "1.84", or null. */
export type StatValue = number | string | null;

export interface MatchStat {
  type: string;
  home: StatValue;
  away: StatValue;
}

export type MatchEventType =
  | "GOAL"
  | "OWN_GOAL"
  | "PENALTY_GOAL"
  | "MISSED_PENALTY"
  | "YELLOW_CARD"
  | "SECOND_YELLOW"
  | "RED_CARD"
  | "SUBSTITUTION"
  | "VAR"
  | "OTHER";

export interface MatchEvent {
  /** Stable React key within one match. */
  id: string;
  minute: number | null;
  extraMinute: number | null;
  side: "home" | "away";
  type: MatchEventType;
  /** Scorer, booked player, or for substitutions the player coming on. */
  player: string | null;
  /** Goal assist; null for every other event type. */
  assist: string | null;
  /** Substitutions only: the player going off. */
  playerOut: string | null;
  /** Upstream wording, e.g. "Second Yellow card" or "Goal cancelled". */
  detail: string | null;
}

export interface LineupPlayer {
  id: number | null;
  name: string;
  number: number | null;
  /** G, D, M or F. */
  position: string | null;
  /** "row:column" on the formation grid, when published. */
  grid: string | null;
}

export interface TeamLineup {
  teamId: number;
  formation: string | null;
  coach: string | null;
  startXI: LineupPlayer[];
  substitutes: LineupPlayer[];
}

export interface MatchDetail extends FootballMatch {
  referee: string | null;
  statistics: MatchStat[];
  events: MatchEvent[];
  /** Null per side until the lineup is published. */
  lineups: { home: TeamLineup | null; away: TeamLineup | null };
}

export interface MatchesResponse {
  matches: FootballMatch[];
  /** When the server last fetched from API-Football (ISO 8601). */
  updatedAt: string;
}

export interface MatchDetailResponse {
  detail: MatchDetail;
  updatedAt: string;
}

export type ApiErrorCode =
  | "NOT_CONFIGURED"
  | "BAD_REQUEST"
  | "NOT_FOUND"
  | "RATE_LIMITED"
  | "QUOTA_EXCEEDED"
  | "UPSTREAM_AUTH"
  | "PLAN_RESTRICTED"
  | "UPSTREAM_TIMEOUT"
  | "UPSTREAM_ERROR";

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string; retryAfterSeconds?: number };
}
