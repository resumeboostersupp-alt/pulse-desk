// e2e7: how often the regular gap check runs, in words, from the checks written in the last seven days (gapLog's
// `checks`). The gaps page said "about one every quarter of an hour" while the check ran inside the database windows,
// about every 30 minutes (305 checks in the 7 days to 2026-12-25 17:02Z: one every 33 minutes). At that cadence a gap
// that one check misses is written down as closed and starts again (bets.server.ts SPELL_MINUTES, 50), which the page now
// says beside "how long they lasted". Pure.
import { SPELL_MINUTES } from "./spells.ts";

const WEEK_MIN = 7 * 24 * 60;

/** Minutes between checks over the week, to the nearest 5 (at least 5); null under 7 checks (too few to say). */
export function checkEveryMinutes(checks7d: number | null | undefined): number | null {
  const n = Number(checks7d);
  if (!Number.isFinite(n) || n < 7) return null;
  return Math.max(5, Math.round(WEEK_MIN / n / 5) * 5);
}

/** "about one every 35 minutes" (or "about one an hour" and so on), or the fallback when too few checks are written. */
export function checkEveryWords(checks7d: number | null | undefined, fallback = "about every half hour"): string {
  const m = checkEveryMinutes(checks7d);
  if (m == null) return fallback;
  if (m >= 60 && m % 60 === 0) return m === 60 ? "about one an hour" : `about one every ${m / 60} hours`;
  return `about one every ${m} minutes`;
}

/** Whether one missed check ends a spell at this cadence (two checks apart is past the spell's span). */
export function oneMissEnds(checks7d: number | null | undefined): boolean {
  const m = checkEveryMinutes(checks7d);
  return m != null && 2 * m > SPELL_MINUTES;
}
