/**
 * API-Football v3 `/fixtures` payloads, limited to the fields this app reads.
 * Fields are loose (optional, nullable) because upstream omits them by competition coverage.
 */

export interface ApiEnvelope<T> {
  get?: string;
  parameters?: Record<string, string> | unknown[];
  /** `[]` on success; an object or array of messages on failure, even with HTTP 200. */
  errors?: Record<string, unknown> | unknown[] | null;
  results?: number;
  paging?: { current: number; total: number };
  response?: T[];
}

export interface ApiTeam {
  id: number;
  name: string;
  logo?: string | null;
  winner?: boolean | null;
}

export interface ApiFixture {
  fixture: {
    id: number;
    referee?: string | null;
    timezone?: string;
    date: string;
    timestamp?: number;
    periods?: { first: number | null; second: number | null };
    venue?: { id?: number | null; name?: string | null; city?: string | null } | null;
    status: { long?: string; short: string; elapsed?: number | null; extra?: number | null };
  };
  league: {
    id: number;
    name: string;
    country?: string;
    logo?: string | null;
    flag?: string | null;
    season?: number;
    round?: string | null;
  };
  teams: { home: ApiTeam; away: ApiTeam };
  goals: { home: number | null; away: number | null };
  score?: unknown;
  /** Present on `/fixtures?id=` responses. */
  events?: ApiEvent[] | null;
  lineups?: ApiLineup[] | null;
  statistics?: ApiTeamStatistics[] | null;
}

export interface ApiPersonRef {
  id: number | null;
  name: string | null;
}

export interface ApiEvent {
  time: { elapsed: number | null; extra?: number | null };
  team: { id: number; name?: string; logo?: string | null };
  player?: ApiPersonRef | null;
  assist?: ApiPersonRef | null;
  type: string;
  detail?: string | null;
  comments?: string | null;
}

export interface ApiLineupPlayer {
  player: { id: number | null; name: string; number?: number | null; pos?: string | null; grid?: string | null };
}

export interface ApiLineup {
  team: { id: number; name?: string; logo?: string | null };
  coach?: { id?: number | null; name?: string | null; photo?: string | null } | null;
  formation?: string | null;
  startXI?: ApiLineupPlayer[] | null;
  substitutes?: ApiLineupPlayer[] | null;
}

export interface ApiTeamStatistics {
  team: { id: number; name?: string; logo?: string | null };
  statistics: { type: string; value: number | string | null }[];
}
