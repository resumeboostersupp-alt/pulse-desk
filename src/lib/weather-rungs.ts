// What today's observations already say about a weather ladder's rungs. Pure; display only.
//
// A daily high can only rise from the highest reading so far, and a daily low only fall from the lowest. The
// observation here is the METAR (airport report, tenths of a degree Celsius turned into Fahrenheit), not the official
// climate report the contracts settle on, which rounds differently. So a rung is called settled by the observation
// only with a one-degree margin: "out" when even a final reading one degree on the safe side of today's extreme could
// not make it true, "reached" when it is already true with the same margin. Everything else is "open".

import { strikeHolds, type Strike } from "./events.ts";

export type RungState = "out" | "reached" | "open" | "unknown";

/** The state of one rung given the extreme so far today (°F) for a daily "high" or "low" contract. */
export function rungState(strike: Strike | null | undefined, kind: "high" | "low", extremeF: number | null | undefined): RungState {
  if (!strike || extremeF == null || !Number.isFinite(extremeF)) return "unknown";
  // The furthest the official reading could plausibly sit from the METAR on the side that keeps a rung alive.
  const bound = kind === "high" ? Math.floor(extremeF) - 1 : Math.ceil(extremeF) + 1;
  const holdsAt = strikeHolds(strike, bound);
  if (holdsAt == null) return "unknown";
  const { type, floor, cap } = strike;
  if (kind === "high") {
    // Every final reading is at least `bound`. "less"/"between" rungs fail for every reading above their cap.
    if ((type === "less" || type === "less_or_equal" || type === "between") && cap != null && !holdsAt && bound > (type === "less" ? cap - 1 : cap)) return "out";
    if ((type === "greater" || type === "greater_or_equal") && holdsAt) return "reached";
    return "open";
  }
  // Daily low: every final reading is at most `bound`.
  if ((type === "greater" || type === "greater_or_equal" || type === "between") && floor != null && !holdsAt && bound < (type === "greater" ? floor + 1 : floor)) return "out";
  if ((type === "less" || type === "less_or_equal") && holdsAt) return "reached";
  return "open";
}

export const RUNG_WORDS: Record<RungState, string> = {
  out: "already out by today's observation",
  reached: "already reached by today's observation",
  open: "still open",
  unknown: "–",
};
