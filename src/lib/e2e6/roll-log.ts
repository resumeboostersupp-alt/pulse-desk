// e2e6 (amendment 2026-12-25-e2e6-futures-rolls-kept-joined): a continuous future's contract rolls, kept once found.
// commodities3 joins a roll only while it is the newest bar (tab-extras.ts joinLastRoll, from the exchange's previous
// close), so from the next session on, the week, month, year and 52-week figures read across the old contract's last
// close again: corn's December-to-March step on 2026-12-14 (+4.4% on a +0.45% day) sat inside its month change until
// 2027-01-13. Each join found at the newest bar is kept here (kv COMMOD_ROLL_LOG_KEY) and laid on the same Yahoo closes
// on every later read. Pure: no request, no store access.
import type { Close, RollJoin } from "../tab-extras.ts";

export const COMMOD_ROLL_LOG_KEY = "commod-roll-log:v1";
/** A join older than this is dropped: the tab's longest span is two years of daily closes. */
export const ROLL_LOG_KEEP_DAYS = 800;

/** Yahoo symbol -> the joins found, oldest first. */
export type RollLog = Record<string, RollJoin[]>;

const DAY = 86_400_000;
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** The log with `join` added for `symbol` (one join a day: a later find on the same day replaces it), old joins dropped. */
export function addRollJoin(log: RollLog | null | undefined, symbol: string, join: RollJoin, now: number): RollLog {
  const out: RollLog = {};
  const cut = dayOf(now - ROLL_LOG_KEEP_DAYS * DAY);
  for (const [s, js] of Object.entries(log ?? {})) {
    const kept = (Array.isArray(js) ? js : []).filter((j) => j && typeof j.day === "string" && j.day >= cut && finite(j.gap));
    if (kept.length) out[s] = kept;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(join.day) || !finite(join.gap) || !(join.gap > -1)) return out;
  out[symbol] = [...(out[symbol] ?? []).filter((j) => j.day !== join.day), { day: join.day, gap: join.gap }].sort((a, b) => a.day.localeCompare(b.day));
  return out;
}

/**
 * The closes with every kept join laid on: a close dated before a join's day is scaled by 1 + gap (ratio
 * back-adjustment, as joinLastRoll does), joins compounding. A join on the newest bar's day is left to joinLastRoll (it is
 * found again from today's print), and a join whose day has no close in the series is not laid (the series is not the
 * one it was found on). Returns the joins laid.
 */
export function applyKeptJoins(bars: readonly Close[], joins: readonly RollJoin[] | null | undefined): { bars: Close[]; laid: RollJoin[] } {
  const sorted = [...bars].sort((a, b) => a.t - b.t);
  if (!sorted.length || !joins?.length) return { bars: sorted, laid: [] };
  const newest = dayOf(sorted[sorted.length - 1].t);
  const days = new Set(sorted.map((b) => dayOf(b.t)));
  const laid = joins.filter((j) => j && finite(j.gap) && j.gap > -1 && j.day < newest && days.has(j.day)).sort((a, b) => a.day.localeCompare(b.day));
  if (!laid.length) return { bars: sorted, laid };
  const out = sorted.map((b) => {
    const d = dayOf(b.t);
    let k = 1;
    for (const j of laid) if (d < j.day) k *= 1 + j.gap;
    return k === 1 ? b : { t: b.t, c: b.c * k };
  });
  return { bars: out, laid };
}
