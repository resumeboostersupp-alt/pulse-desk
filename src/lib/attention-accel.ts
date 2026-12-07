// Attention ACCELERATION (owner research item 14): how far today's headline count sits above the stock's own usual,
// and whether it has been rising over the last 5 days read — acceleration, not level. Pure. The counts come from the
// sentiment collector's day-by-day 24-hour headline counts (MediaRecord.seen in src/lib/sentiment.ts); the same
// arithmetic serves any other count series (the Mastodon tag counts). Untested: forward record
// 2026-12-07-attention-accel-forward (rules fixed there; any change is a new entry).

export const ACCEL_ID = "2026-12-07-attention-accel-forward";
export const ACCEL_RULE = Object.freeze({ minDays: 10, lookbackDays: 30, usualOf: 20, sdFloor: 1, z: 2, trendDays: 5 });

export type DayCount = { day: string; n24: number };
export type AccelLabel = "accelerating" | "rising" | "about usual" | "fading" | "–";
export type Accel = { label: AccelLabel; z: number | null; trend5: number | null; usual: number | null; sd: number | null; today: number | null; days: number; why: string | null };

const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);

/**
 * Today's count against the stock's earlier days read within the last 30 calendar days (at least 10 of them; the
 * latest 20 make the usual). Z = (today - usual) / max(sd, 1); TREND5 = mean of the last 5 days read (today included)
 * minus the usual. Accelerating: Z >= 2 and TREND5 > 0. Rising: Z >= 1 or TREND5 >= sd. Fading: Z <= -1.
 */
export function accelOf(seen: readonly DayCount[] | null | undefined, today: string, n24: number | null): Accel {
  const none = (why: string, days = 0): Accel => ({ label: "–", z: null, trend5: null, usual: null, sd: null, today: n24, days, why });
  if (n24 == null || !Number.isFinite(n24)) return none("No count for today.");
  const t = dayMs(today);
  const prior = (seen ?? []).filter((s) => s.day < today && t - dayMs(s.day) <= ACCEL_RULE.lookbackDays * 86400_000 && Number.isFinite(s.n24)).sort((a, b) => (a.day < b.day ? -1 : 1));
  if (prior.length < ACCEL_RULE.minDays) return none(`${prior.length} earlier days read in the last ${ACCEL_RULE.lookbackDays}; ${ACCEL_RULE.minDays} are needed.`, prior.length);
  const base = prior.slice(-ACCEL_RULE.usualOf).map((s) => s.n24);
  const usual = base.reduce((a, b) => a + b, 0) / base.length;
  const sd = Math.sqrt(base.reduce((a, b) => a + (b - usual) ** 2, 0) / Math.max(1, base.length - 1));
  const z = (n24 - usual) / Math.max(sd, ACCEL_RULE.sdFloor);
  const last = [...prior.slice(-(ACCEL_RULE.trendDays - 1)).map((s) => s.n24), n24];
  const trend5 = last.reduce((a, b) => a + b, 0) / last.length - usual;
  const label: AccelLabel = z >= ACCEL_RULE.z && trend5 > 0 ? "accelerating" : z >= 1 || trend5 >= Math.max(sd, ACCEL_RULE.sdFloor) ? "rising" : z <= -1 ? "fading" : "about usual";
  return { label, z, trend5, usual, sd, today: n24, days: prior.length, why: null };
}

export const isAccelerating = (a: Accel) => a.label === "accelerating";
