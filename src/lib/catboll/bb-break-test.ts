/**
 * The scorer of 2026-12-19-catboll-squeeze-volume-break-history (research/register.json), written after the entry was
 * committed and before any outcome. Pure: no file, network or clock. scripts/backtest-catboll-bb-break.mjs feeds it the
 * cached daily bars in GitHub Actions (.github/workflows/catboll-backtest.yml), never on the builders' Mac.
 *
 * Everything but the volume rule is the failed entry 2026-12-14-bb-squeeze-direction-history's, imported, not copied:
 * prepare (eligibility, bands, percentile, SMA50), the break-up definition, the trend filter, the weekly cohorts
 * (directionSplit), the random-entry baseline (randomDraws). Trades of the judged kind carry filtered = true; the
 * comparison kind (trend-filtered break-ups without the volume rule) carries filtered = false, so directionSplit's
 * "unfiltered" figures ARE the comparison and its diff is judged minus comparison.
 */
import { sma } from "../indicators.ts";
import { directionSplit, prepare, randomDraws, type Bars, type DirectionSplit, type Prepared, type Trade } from "../bb-squeeze-tests.ts";
import { CUTOFF, DEV_END, HELD_START } from "../bb-squeeze-tests.ts";
import { normCdf } from "../harness.ts";

export const BREAK_ID = "2026-12-19-catboll-squeeze-volume-break-history";
export const HOLD = 10;
export const HOLD_REPORTED = 20;
export const VOLUME_X = 1.5;
export const MIN_HELD_TRADES = 200;
export const SEED = 20261219;
const MIN_BARS = 271;
const COST = 0.005;

export type PreparedV = Prepared & { v: number[] | null };
export const prepareV = (s: string, bars: Bars): PreparedV => ({ ...prepare(s, bars), v: bars.volume });

/** v(t) / mean(v(t-20..t-1)); null when any of the 21 volumes is missing or not above 0. */
export function volumeMultiple(v: readonly (number | null | undefined)[] | null, t: number): number | null {
  if (!v || t < 20) return null;
  let sum = 0;
  for (let j = t - 20; j < t; j++) {
    const x = v[j];
    if (x == null || !Number.isFinite(x) || x <= 0) return null;
    sum += x;
  }
  const now = v[t];
  if (now == null || !Number.isFinite(now) || now <= 0) return null;
  return now / (sum / 20);
}

export type Counts = { breakups: number; trend: number; noVolume: number; judged: number };

/** Both kinds' trades for one stock at a hold of `hold` bars, each kind with its own 10-session overlap rule. */
export function volumeBreakTrades(p: PreparedV, spy: ReadonlyMap<string, number>, spy200: ReadonlyMap<string, boolean>, hold: number, counts?: Counts): Trade[] {
  const out: Trade[] = [];
  let lastCmp = -Infinity;
  let lastJudged = -Infinity;
  const c = p.c;
  for (let i = MIN_BARS - 1; i + 1 + hold < c.length; i++) {
    if (!p.eligible[i]) continue;
    const up = p.upper[i];
    const upPrev = p.upper[i - 1];
    if (up == null || upPrev == null || !(c[i] > up) || !(c[i - 1] <= upPrev)) continue;
    let was = false;
    for (let s = i - 5; s <= i - 1; s++) if (p.pct[s] != null && p.pct[s]! <= 0.2) was = true;
    if (!was) continue;
    if (counts) counts.breakups++;
    const s0 = spy.get(p.days[i]);
    const s63 = spy.get(p.days[i - 63]);
    const rs = s0 != null && s63 != null ? c[i] / c[i - 63] - 1 - (s0 / s63 - 1) : null;
    const trend = p.sma50[i] != null && c[i] > p.sma50[i]! && rs != null && rs > 0;
    if (!trend) continue;
    const entryDay = p.days[i + 1];
    const exitDay = p.days[i + 1 + hold];
    const sIn = spy.get(entryDay);
    const sOut = spy.get(exitDay);
    if (sIn == null || sOut == null) continue;
    if (counts) counts.trend++;
    const vm = volumeMultiple(p.v, i);
    if (vm == null && counts) counts.noVolume++;
    const judged = vm != null && vm >= VOLUME_X;
    const net = c[i + 1 + hold] / c[i + 1] - 1 - COST;
    const trade: Trade = { s: p.s, day: p.days[i], entryDay, exitDay, net, excess: net - (sOut / sIn - 1), filtered: false, spyUp: spy200.get(p.days[i]) ?? null };
    if (i - lastCmp >= 10) {
      out.push(trade);
      lastCmp = i;
    }
    if (judged && i - lastJudged >= 10) {
      if (counts) counts.judged++;
      out.push({ ...trade, filtered: true });
      lastJudged = i;
    }
  }
  return out;
}

const splitOf = (signal: string, end: string): "dev" | "held" | null => (signal <= DEV_END ? "dev" : signal >= HELD_START && end <= CUTOFF ? "held" : null);

export type BreakResult = { hold: number; dev: DirectionSplit; held: DirectionSplit; pHeld: number; counts: Counts };

export function volumeBreak(stocks: readonly PreparedV[], spyDays: readonly string[], spyClose: readonly number[], hold: number, draws = 200): BreakResult {
  const spy = new Map(spyDays.map((d, i) => [d, spyClose[i]]));
  const s200 = sma(spyClose, 200);
  const spy200 = new Map(spyDays.map((d, i) => [d, s200[i] == null ? null : spyClose[i] > s200[i]!] as const).filter((x): x is [string, boolean] => x[1] != null));
  const counts: Counts = { breakups: 0, trend: 0, noVolume: 0, judged: 0 };
  const all = stocks.flatMap((p) => volumeBreakTrades(p, spy, spy200, hold, counts));
  const dev = all.filter((t) => splitOf(t.day, t.exitDay) === "dev");
  const held = all.filter((t) => splitOf(t.day, t.exitDay) === "held");
  const res = {
    hold,
    dev: directionSplit(dev, draws ? randomDraws(dev.filter((t) => t.filtered), stocks, spy, hold, draws, SEED) : null),
    held: directionSplit(held, draws ? randomDraws(held.filter((t) => t.filtered), stocks, spy, hold, draws, SEED + 1) : null),
  };
  const t = res.held.filtered.t;
  return { ...res, pHeld: t == null || !Number.isFinite(t) ? 1 : 1 - normCdf(t), counts };
}

/** The entry's verdict at H = 10. */
export function breakVerdict(r: BreakResult): "PASS" | "NO EDGE" | "TOO FEW" {
  if (r.held.filtered.trades < MIN_HELD_TRADES) return "TOO FEW";
  const ok =
    (r.dev.filtered.weeklyMean ?? 0) > 0 && (r.dev.filtered.t ?? 0) >= 2 &&
    (r.held.filtered.weeklyMean ?? 0) > 0 && (r.held.filtered.t ?? 0) >= 2 &&
    (r.held.diff.mean ?? 0) > 0 && (r.held.diff.t ?? 0) >= 1;
  return ok ? "PASS" : "NO EDGE";
}
