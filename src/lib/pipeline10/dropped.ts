// pipeline10 (amendment 2026-12-21-pipeline10-dropped-days): Yahoo's batched daily answer (v7 spark) leaves out a session
// whose close lies exactly on the straight line, in clock time, between the closes beside it (NFLX 58.98, 59.46, 59.94:
// 2026-12-08 is not in the answer). A reader that steps by position then counts one session too many. Here: which
// sessions an answer lacks, and the closes that fill them from the site's own stores. Pure; the reads are in
// dropped.server.ts. No close is ever worked out from the line: a session no store holds stays missing.
import { fillHoles, packHoles } from "../pipeline9/pack-holes.ts";

/** One symbol's daily closes, ascending. `filled`: the days that came from a store, with its name. */
export type Closes = { days: string[]; closes: number[]; filled?: Record<string, DroppedStore> };
/** The stores a missing session is looked for in, in this order. */
export const DROPPED_STORES = ["closes_daily", "universe_bars", "marketstack_eod"] as const;
export type DroppedStore = (typeof DROPPED_STORES)[number];

export const STORE_WORDS: Record<DroppedStore, string> = { closes_daily: "the site's stored daily closes", universe_bars: "the site's stored price history", marketstack_eod: "Marketstack's stored bars" };

/** Sessions looked back over: closes_daily holds two years. */
export const LOOK_BACK = 504;

/** A US listing in Yahoo's form (BRK-B, ABR-PD). Coins, currencies, futures, indices and listings abroad are not. */
export const usListing = (symbol: string): boolean => /^[A-Z]{1,5}(-[A-Z]{1,2})?$/.test(symbol);

/** The sessions missing inside a symbol's closes, newest first. */
export const missingSessions = (s: Pick<Closes, "days">, sessions = LOOK_BACK): string[] => packHoles({ d: s.days }, sessions);

/** The closes a store must hold to fill these sessions: the sessions, and the closes either side of each gap. */
export function daysNeeded(s: Pick<Closes, "days">, missing: readonly string[]): string[] {
  const out = new Set<string>(missing);
  for (const m of missing) {
    const k = s.days.findIndex((d) => d > m);
    if (k < 1) continue;
    out.add(s.days[k - 1]);
    out.add(s.days[k]);
  }
  return [...out];
}

/** The closes with each missing session filled that `store` holds and agrees around (fillHoles, 0.2%). The input is not changed. */
export function fillFrom(s: Closes, missing: readonly string[], store: DroppedStore, closes: ReadonlyMap<string, number>): { series: Closes; left: string[] } {
  // The gap's own neighbours in the answer are checked, never a day another store filled.
  const own = s.filled ? { d: s.days.filter((d) => !s.filled![d]), c: s.closes.filter((_, i) => !s.filled![s.days[i]]) } : { d: s.days, c: s.closes };
  const got = fillHoles({ ...own, v: [] }, missing, closes);
  if (!got.filled.length) return { series: s, left: [...missing] };
  const at = new Map(s.days.map((d, i) => [d, s.closes[i]]));
  const filled: Record<string, DroppedStore> = { ...s.filled };
  for (const d of got.filled) {
    at.set(d, closes.get(d)!);
    filled[d] = store;
  }
  const days = [...at.keys()].sort();
  return { series: { ...s, days, closes: days.map((d) => at.get(d)!), filled }, left: missing.filter((d) => !filled[d]) };
}

/** An answer's dated closes (fund-trends.ts sparkDaily) as days and closes; two bars on one day: the later one. */
export function closesOf(d: { t: readonly number[]; c: readonly number[] }): Closes {
  const out: Closes = { days: [], closes: [] };
  d.t.forEach((t, i) => {
    const day = new Date(t).toISOString().slice(0, 10);
    if (out.days[out.days.length - 1] === day) out.closes[out.closes.length - 1] = d.c[i];
    else {
      out.days.push(day);
      out.closes.push(d.c[i]);
    }
  });
  return out;
}

const utcMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
/**
 * Whether `close` on `day` lies exactly on the line between its neighbours as Yahoo's own single-precision closes: the
 * condition every session it left out meets (22 of 22 with whole-cent moves on 2026-12-21). To the cent only is not
 * enough: crude's 65.01, 65.46, 65.91 is a hair off in single precision, and Yahoo's answer holds the 65.46.
 */
export function onLine(before: { day: string; close: number }, at: { day: string; close: number }, after: { day: string; close: number }): boolean {
  const [a, b, c] = [before.close, at.close, after.close].map(Math.fround);
  const w = (utcMs(at.day) - utcMs(before.day)) / (utcMs(after.day) - utcMs(before.day));
  return w > 0 && w < 1 && a + (c - a) * w === b;
}
/** The same to the cent (a hundredth of a cent under $1): what stored closes from another source can show. */
export function onLineToTheCent(before: { day: string; close: number }, at: { day: string; close: number }, after: { day: string; close: number }): boolean {
  const w = (utcMs(at.day) - utcMs(before.day)) / (utcMs(after.day) - utcMs(before.day));
  return w > 0 && w < 1 && Math.abs(before.close + (after.close - before.close) * w - at.close) <= (at.close >= 1 ? 0.005 : 0.00005) + 1e-9;
}
