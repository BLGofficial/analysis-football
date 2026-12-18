import "server-only";

export interface FootballConfig {
  baseUrl: string;
  apiKey: string;
  /** League ids in ranking order, from FOOTBALL_PRIORITY_LEAGUES. */
  priorityLeagueIds: number[];
}

export const DEFAULT_BASE_URL = "https://v3.football.api-sports.io";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** https only, so the key never travels in clear text; plain http is allowed for a local stub server. */
function normalizeBaseUrl(raw: string | undefined): string | null {
  const value = raw?.trim() || DEFAULT_BASE_URL;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const secure = url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
  if (!secure || url.search || url.hash || url.username || url.password) return null;
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

function parseLeagueIds(raw: string | undefined): number[] {
  return (raw ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => /^\d+$/.test(part))
    .map(Number)
    .filter((id) => id > 0);
}

/**
 * Reads the API-Football settings from the server environment.
 * @returns null when the key is missing or the base URL is unusable; callers answer NOT_CONFIGURED
 */
export function readFootballConfig(env: NodeJS.ProcessEnv = process.env): FootballConfig | null {
  const apiKey = env.FOOTBALL_API_KEY?.trim();
  if (!apiKey) return null;
  const baseUrl = normalizeBaseUrl(env.FOOTBALL_API_BASE_URL);
  if (!baseUrl) return null;
  return { apiKey, baseUrl, priorityLeagueIds: parseLeagueIds(env.FOOTBALL_PRIORITY_LEAGUES) };
}
