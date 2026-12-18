import { connection } from "next/server";

import { cachedJson, errorResponse } from "@/lib/football/http";
import { getMatches } from "@/lib/football/service";

/** Live and upcoming matches for the carousel: `{ matches, updatedAt }`, or `{ error }` with a 4xx/5xx status. */
export async function GET(): Promise<Response> {
  // Waits for a real request. Without it `next build` prerenders this handler, and a build
  // without FOOTBALL_API_KEY would freeze a NOT_CONFIGURED reply into a static file.
  await connection();
  const result = await getMatches();
  return result.ok ? cachedJson(result.data, result.expiresAt) : errorResponse(result.error);
}
