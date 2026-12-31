// kpm182: why a stored Kalshi price is as old as it is. The list of open questions is read a part every half hour (bets.server.ts), so a
// price is some runs old in the best of cases; each half hour that passes without a read makes every price thirty minutes older on top.
// Pure: an age and the half hours (kpm174/half-hours.ts) in, how much of the age the lost half hours are out.
import { CAUSES, HALF_HOUR, type Cause, type HalfHour } from "../kpm174/half-hours.ts";

export type AgeSays = {
  minutes: number;
  /** Finished half hours that began after the price was read: with a read of the list, without one, and by cause. */
  readsSince: number; lostSince: number; byCause: Partial<Record<Cause, number>>;
  /** What the lost half hours added, and the age without them. */
  addedMin: number; withoutLossesMin: number;
};
/** A late read by name reads a few hundred questions, not the next part of the list: for the list's age that half hour is lost too. */
export function ageSays(minutes: number, halves: readonly HalfHour[], now: number): AgeSays {
  const readAt = now - minutes * 60_000, since = halves.filter((h) => { const s = Date.parse(h.slot); return s > readAt && s <= now; });
  const lost = since.filter((h) => h.how === "without a read" || h.how === "read by name"), byCause: Partial<Record<Cause, number>> = {};
  for (const c of CAUSES) { const n = lost.filter((h) => h.cause === c).length; if (n) byCause[c] = n; }
  const addedMin = lost.length * (HALF_HOUR / 60_000);
  return { minutes: Math.round(minutes), readsSince: since.filter((h) => h.how === "read").length, lostSince: lost.length, byCause, addedMin, withoutLossesMin: Math.max(0, Math.round(minutes - addedMin)) };
}
