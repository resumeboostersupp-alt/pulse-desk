// Weekly ranges for the stock funds whose repaired range passed register entry 2026-12-02-stock-fund-range-repair
// (today: EFA and EEM, Arm F), issued live the way the script's "site block" issued them.
// Pure arithmetic: a line-by-line port of scripts/stock-ranges-lib.mjs (loadYahoo, buildSeries as the script calls it
// for a fund, ewma, rankBins, trailing, regimes, sig) and of the site block in scripts/backtest-stock-fund-range.mjs
// (Step 6, `markets`). Nothing here reads the network or the disk: the server function hands in Yahoo chart
// responses, and the test hands in the cached files the script read.
//
// The recipe, as the results file's site.note states it: the range is set only at the last close of the previous
// week and is not rebuilt midweek. Bound = q(label at the origin) x sqrt(5 x EWMA variance at the origin), as a log move
// from the origin's quoted close. The label ranks the trailing 22-day mean of squared daily log returns against the
// series' own earlier values (calm, middling, wild). The quantiles are the results file's table for the origin's year
// (z through 31 December of the year before); a year the file does not hold issues no range.
import type { StockFundRange } from "./stock-fund-range-results.ts";

export const M = 22;
export const ROWS = 5;
export const LEVELS = [0.5, 0.8, 0.95] as const;
/** Per level index: (lower, upper) positions in the six quantiles (0.025, 0.1, 0.25, 0.75, 0.9, 0.975). */
export const QIDX = [[2, 3], [1, 4], [0, 5]] as const;
export const TERCILES = ["calm", "middling", "wild"] as const;
export type Tercile = (typeof TERCILES)[number];

const DAYMS = 86400000;
const dayOf = (d: string) => Math.round(Date.parse(d + "T00:00:00Z") / DAYMS);
const dateOf = (n: number) => new Date(n * DAYMS).toISOString().slice(0, 10);
const dow = (n: number) => (((n + 4) % 7) + 7) % 7; // 0 = Sunday
const mondayOfDay = (n: number) => n - ((dow(n) + 6) % 7);

export function sig(v: number | null | undefined, d = 5): number | null {
  if (v == null || !Number.isFinite(v)) return null;
  return Number(v.toPrecision(d));
}

// ---------------- reading a Yahoo chart response (loadYahoo + the fund rows + buildSeries) ----------------
export type FundChart = {
  chart?: {
    result?: Array<{
      meta?: { gmtoffset?: number; exchangeTimezoneName?: string };
      timestamp?: number[];
      indicators?: { quote?: Array<{ close?: Array<number | null> }>; adjclose?: Array<{ adjclose?: Array<number | null> }> };
      events?: { dividends?: Record<string, { date: number; amount: number }> };
    }> | null;
  };
};
export type FundSeries = {
  /** dates[k] is the date of ret[k] (from the previous kept row). */
  dates: string[];
  ret: Float64Array;
  /** The quoted close after each return (the range is applied to the quoted close at the origin). */
  close: number[];
  /** Dividends Yahoo lists, dated like the rows (timestamp + gmtoffset). */
  dividends: Array<{ date: string; amount: number }>;
  tz: string | null;
};

/**
 * One fund series exactly as the script keeps it: rows dated by (timestamp + meta.gmtoffset); rows after `lastDay`
 * dropped (the script's LAST_DAY; none live); a null or non-positive close dropped; a repeated date replacing the
 * row before it; then rows with no positive adjusted close dropped; returns on the adjusted close (value including
 * payouts), closes as quoted. null when fewer than two rows are left.
 */
export function fundSeriesFromChart(json: FundChart, lastDay?: string): FundSeries | null {
  const res = json?.chart?.result?.[0];
  const stamps = res?.timestamp;
  const q = res?.indicators?.quote?.[0];
  if (!res || !stamps || !q?.close) return null;
  const off = res.meta?.gmtoffset ?? 0;
  const adj = res.indicators?.adjclose?.[0]?.adjclose ?? null;
  const rows: Array<{ date: string; close: number; adj: number | null }> = [];
  for (let k = 0; k < stamps.length; k++) {
    const date = new Date((stamps[k] + off) * 1000).toISOString().slice(0, 10);
    if (lastDay && date > lastDay) continue;
    const close = q.close[k];
    if (close == null || !(close > 0)) continue;
    const a = adj ? (adj[k] ?? null) : null;
    if (rows.length && rows[rows.length - 1].date === date) { rows[rows.length - 1] = { date, close, adj: a }; continue; }
    rows.push({ date, close, adj: a });
  }
  const kept = rows.filter((r) => r.adj != null && r.adj > 0);
  if (kept.length < 2) return null;
  const dates: string[] = [], close: number[] = [];
  const ret = new Float64Array(kept.length - 1);
  for (let k = 1; k < kept.length; k++) {
    dates.push(kept[k].date);
    ret[k - 1] = Math.log((kept[k].adj as number) / (kept[k - 1].adj as number));
    close.push(kept[k].close);
  }
  const dividends = Object.values(res.events?.dividends ?? {})
    .map((d) => ({ date: new Date((d.date + off) * 1000).toISOString().slice(0, 10), amount: d.amount }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  return { dates, ret, close, dividends, tz: res.meta?.exchangeTimezoneName ?? null };
}

// ---------------- forecast and label (ewma, rankBins, trailing, regimes) ----------------
/** EWMA: v_M = mean r_0^2..r_M^2, then v_t = 0.94 v_(t-1) + 0.06 r_t^2. NaN before M. */
export function ewma(ret: Float64Array): Float64Array {
  const N = ret.length;
  const v = new Float64Array(N).fill(NaN);
  if (N > M) {
    let s = 0;
    for (let k = 0; k <= M; k++) s += ret[k] * ret[k];
    v[M] = s / (M + 1);
    for (let t = M + 1; t < N; t++) v[t] = 0.94 * v[t - 1] + 0.06 * ret[t] * ret[t];
  }
  return v;
}

/** For each t >= from with a finite value: the share of EARLIER finite values strictly below it, binned by cuts; -1 with fewer than minCount earlier values. */
export function rankBins(vals: Float64Array, from: number, minCount: number, cuts: number[]): Int8Array {
  const N = vals.length;
  const idx: number[] = [];
  for (let t = from; t < N; t++) if (Number.isFinite(vals[t])) idx.push(t);
  const sorted = Float64Array.from(idx, (t) => vals[t]).sort();
  const lowerBound = (x: number) => { let lo = 0, hi = sorted.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < x) lo = mid + 1; else hi = mid; } return lo; };
  const bit = new Int32Array(sorted.length + 2);
  const add = (i: number) => { for (; i < bit.length; i += i & -i) bit[i]++; };
  const sum = (i: number) => { let r = 0; for (; i > 0; i -= i & -i) r += bit[i]; return r; };
  const out = new Int8Array(N).fill(-1);
  let count = 0;
  for (const t of idx) {
    const lo = lowerBound(vals[t]);
    if (count >= minCount) {
      const below = sum(lo) / count;
      let b = 0;
      while (b < cuts.length && below >= cuts[b]) b++;
      out[t] = b;
    }
    add(lo + 1);
    count++;
  }
  return out;
}

/** Trailing 22-day mean of r^2 (the label input). */
export function trailing(ret: Float64Array): Float64Array {
  const S = new Float64Array(ret.length + 1);
  for (let k = 0; k < ret.length; k++) S[k + 1] = S[k] + ret[k] * ret[k];
  const tm = new Float64Array(ret.length).fill(NaN);
  for (let t = M - 1; t < ret.length; t++) tm[t] = (S[t + 1] - S[t - M + 1]) / M;
  return tm;
}

/** calm < 1/3, middling < 2/3, else wild; unlabelled (-1) with fewer than 250 earlier values. */
export function regimes(ret: Float64Array): Int8Array {
  return rankBins(trailing(ret), M - 1, 250, [1 / 3, 2 / 3]);
}

// ---------------- the issued range ----------------
export type FundRange = {
  originDate: string;
  /** The Monday of the week the range is for, and its Friday. */
  targetWeek: string;
  targetFriday: string;
  rows: number;
  closeAtOrigin: number;
  ewmaDailyVariance: number;
  swingLog5d: number;
  label: Tercile;
  /** [level, low log move, high log move, low price, high price], printed like the results file (5 and 6 significant digits). */
  ranges: Array<[number, number, number, number, number]>;
  /** Dividends whose ex-date Yahoo already lists inside the target week, and their sum (0 when none). */
  payouts: Array<{ date: string; amount: number }>;
  payoutTotal: number;
};

/** The week a range is issued for on `today` (a date in the fund's own time zone): the week of the next weekday on or after today. */
export function targetWeekOf(today: string): string {
  let n = dayOf(today);
  while (dow(n) === 0 || dow(n) === 6) n++;
  return dateOf(mondayOfDay(n));
}

/** The quantile table for an origin year, from the results file's site class (only its own year is held). */
export function tableFor(results: StockFundRange, cls: string, year: number): Record<Tercile, number[] | null> | null {
  const c = results.site.classes.find((x) => x.cls === cls);
  if (!c || !c.quantiles || c.quantiles.year !== year || !c.quantiles.byLabel) return null;
  const by = c.quantiles.byLabel as Record<string, { q: number[] | null } | undefined>;
  return { calm: by.calm?.q ?? null, middling: by.middling?.q ?? null, wild: by.wild?.q ?? null };
}

/**
 * The range for the week that starts on `targetWeek` (a Monday): origin = the last row dated before that Monday,
 * which must fall in the week before (else stale: null). No range when the origin is unlabelled, has no forecast,
 * or its year's quantile table is not in the results file.
 */
export function issueFundWeek(s: FundSeries, targetWeek: string, table: (year: number) => Record<Tercile, number[] | null> | null): FundRange | null {
  let t = s.dates.length - 1;
  while (t >= 0 && s.dates[t] >= targetWeek) t--;
  if (t < 0) return null;
  const monday = dayOf(targetWeek);
  if (dayOf(s.dates[t]) < monday - 7) return null;
  const V = ewma(s.ret);
  const G = regimes(s.ret);
  const lab = G[t];
  const v = V[t];
  if (lab < 0 || !(v > 0)) return null;
  const tb = table(Number(s.dates[t].slice(0, 4)));
  const q = tb?.[TERCILES[lab]];
  if (!q || q.length !== 6 || q.some((x) => !Number.isFinite(x))) return null;
  const sd = Math.sqrt(ROWS * v);
  const base = s.close[t];
  const ranges = LEVELS.map((p, l) => {
    const lo = q[QIDX[l][0]] * sd, hi = q[QIDX[l][1]] * sd;
    return [p, sig(lo, 5)!, sig(hi, 5)!, sig(base * Math.exp(lo), 6)!, sig(base * Math.exp(hi), 6)!] as [number, number, number, number, number];
  });
  const friday = dateOf(monday + 4);
  const payouts = s.dividends.filter((d) => d.date >= targetWeek && d.date <= friday);
  return {
    originDate: s.dates[t],
    targetWeek,
    targetFriday: friday,
    rows: ROWS,
    closeAtOrigin: sig(base, 6)!,
    ewmaDailyVariance: sig(v, 6)!,
    swingLog5d: sig(sd, 5)!,
    label: TERCILES[lab],
    ranges,
    payouts,
    payoutTotal: payouts.reduce((a, d) => a + d.amount, 0),
  };
}

/** The funds the results file lets the site show a range for, with their class. */
export function shownFunds(results: StockFundRange): Array<{ symbol: string; cls: string }> {
  return results.site.classes.filter((c) => c.showRange && !c.void).flatMap((c) => c.funds.map((symbol) => ({ symbol, cls: c.cls })));
}
