import type { MatchStatus } from "@/types/football";

/** True while the ball is in play or at half-time: the states that need polling. Safe for client code. */
export function isInPlay(status: MatchStatus): boolean {
  return status === "LIVE" || status === "HT";
}

/** True once there is a score worth showing instead of the kickoff time. */
export function hasScore(status: MatchStatus): boolean {
  return status === "LIVE" || status === "HT" || status === "FT";
}
