// The conformal 5- and 20-bar ranges for the fourteen markets the market pages range (models5 stage A; history
// 2026-12-12-m5-conformal-assets-history: passed at both horizons in every class and swing third; forward record
// 2026-12-13-m5-conformal-assets-forward). A NEW version shown beside the older weekly and monthly ranges, which stay.
//
// The arithmetic is the history script's (scripts/backtest-models5-ranges.mjs, assets arm): sigma is the EWMA(0.94)
// daily swing through the origin; the group is the class and the origin's own-history third (its 60-bar realised swing
// ranked among the 500 bars before it); the edges come from the frozen table in models5-ranges-results.ts.
// Pure: no database, no network, no clock.
import { ewmaVariance, liveRange, type FrozenTable } from "./conformal.ts";
import { hasClosed, nextSession } from "./nyse-calendar.ts";
import { localDate, type ClassId, type Kind } from "./ranges.ts";

/** The history test's class for each range class of ranges.ts. */
export const ASSET_CLASS: Readonly<Partial<Record<ClassId, string>>> = {
  "us-stock-funds": "stock funds",
  "foreign-stock-funds": "stock funds",
  "bond-funds": "bond funds",
  "commodity-funds": "commodity funds",
  crypto: "coins",
  currencies: "currencies",
};

export const ASSET_HORIZONS = [5, 20] as const;

/** The note a currency's range carries: the test read the dollar fund and currency futures, the card shows spot rates. */
export const SPOT_NOTE = "Tested on the dollar fund and currency futures; shown on the spot rate.";

/** The swing third the history test cut: where the origin's 60-bar swing ranks among the 500 bars before it. Null under 560 moves. */
export function ownThird(ret: ArrayLike<number>): "calm" | "middling" | "wild" | null {
  const n = ret.length;
  if (n < 561) return null;
  const sq = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sq[i + 1] = sq[i] + ret[i] * ret[i];
  // rv60 at move index t: the root mean square of moves t-59..t.
  const rv = (t: number) => Math.sqrt((sq[t + 1] - sq[t - 59]) / 60);
  const t = n - 1;
  const now = rv(t);
  let below = 0;
  for (let j = t - 500; j < t; j++) if (rv(j) < now) below++;
  return below < 500 / 3 ? "calm" : below < 1000 / 3 ? "middling" : "wild";
}

/** The date `h` trading days after `origin`: exchange sessions for funds, weekdays for currencies, calendar days for coins. */
export function barsAfter(origin: string, h: number, kind: Kind): string {
  if (kind === "fund") {
    let d = origin;
    for (let i = 0; i < h; i++) d = nextSession(d);
    return d;
  }
  let t = Date.parse(`${origin}T00:00:00Z`);
  let left = h;
  while (left > 0) {
    t += 86400_000;
    const wd = new Date(t).getUTCDay();
    if (kind === "crypto" || (wd !== 0 && wd !== 6)) left--;
  }
  return new Date(t).toISOString().slice(0, 10);
}

export type AssetRange = {
  h: number;
  origin: string;
  target: string;
  close: number;
  group: string;
  fromPooled: boolean;
  n: number;
  /** [level, low log move, high log move, low price, high price] for 50, 80 and 95 in 100 where the table has them. */
  ranges: Array<[number, number, number, number, number]>;
  through: string;
};

/**
 * The live range for one market from its series (log moves `ret`, quoted closes `closes`, dates `dates`, as ranges.ts
 * seriesFromChart returns them). Null when the series is too short or the class has no table.
 */
/**
 * The first local day whose bar is not finished yet, as seriesFromChart's `cutoff` (dataaudit10 F7). A live Yahoo chart
 * ends with the running bar (today's, mid-session; a coin's UTC day; a currency's day), and a range issued from it is
 * built around an intraday price and a partial-day return while it is graded from that bar's final close and its table
 * was fitted on finished bars only. A fund's bar is finished once the NYSE session has closed (15 minutes settle); a
 * coin's or a currency's bar on the next local day. Undefined: nothing to drop.
 */
export function finishedCutoff(kind: Kind, nowMs: number, tz: string): string | undefined {
  const today = localDate(nowMs, tz);
  if (kind === "fund") return hasClosed(today, nowMs) ? undefined : today;
  return today;
}

export function assetRange(args: { cls: ClassId; kind: Kind; dates: readonly string[]; ret: ArrayLike<number>; closes: readonly number[]; table: FrozenTable }): AssetRange | null {
  const cls = ASSET_CLASS[args.cls];
  const n = args.ret.length;
  if (!cls || n < 561 || args.closes.length !== n) return null;
  const third = ownThird(args.ret);
  if (!third) return null;
  const v = ewmaVariance(args.ret);
  const sigma = Math.sqrt(v[n - 1]);
  const close = args.closes[n - 1];
  if (!(sigma > 0) || !(close > 0)) return null;
  const group = `${cls}|${third}`;
  const out: AssetRange["ranges"] = [];
  let fromPooled = false, size = 0;
  for (const level of [0.5, 0.8, 0.95]) {
    const r = liveRange(args.table, group, close, sigma, level);
    if (!r) continue;
    fromPooled = r.fromPooled;
    size = r.n;
    out.push([level, Math.log(r.low / close), Math.log(r.high / close), r.low, r.high]);
  }
  if (!out.some((r) => r[0] === 0.8)) return null;
  const origin = args.dates[n - 1];
  return { h: args.table.horizon, origin, target: barsAfter(origin, args.table.horizon, args.kind), close, group, fromPooled, n: size, ranges: out, through: args.table.through };
}
