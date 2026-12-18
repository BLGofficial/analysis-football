import { cachedJson, errorResponse } from "@/lib/football/http";
import { getMatchDetail } from "@/lib/football/service";

/** One match with statistics, events and lineups: `{ detail, updatedAt }`, or `{ error }`. */
export async function GET(_request: Request, ctx: RouteContext<"/api/matches/[id]">): Promise<Response> {
  const { id } = await ctx.params;
  const result = await getMatchDetail(id);
  return result.ok ? cachedJson(result.data, result.expiresAt) : errorResponse(result.error);
}
