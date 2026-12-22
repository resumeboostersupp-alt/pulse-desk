// sentiment5: the arithmetic of the registered history test 2026-12-22-sentiment5-btc-fund-flows-history (registered
// before this file existed; research/register.json). Pure: no network, no clock. scripts/sentiment5-flows.mjs reads
// TFTC's daily US spot bitcoin fund flows and Coinbase's BTC-USD daily closes in GitHub Actions and calls this; the
// aggregates go to src/lib/sentiment5/flows-results.ts.
//
// Every constant below is the registration's; changing one is a new register entry.
import { mulberry32, nwT } from "../coin-flow-forward.ts";

export const FLOWS_ID = "2026-12-22-sentiment5-btc-fund-flows-history";
export const FLOWS_RULE = Object.freeze({
  sumSessions: 5,
  pctWindow: 250,
  horizons: [5, 20] as const,
  topPct: 0.8,
  cost: 0.002,
  passT: 2.4,
  placeboDraws: 200,
  placeboSeed: 20261222,
  minShift: 30,
  placeboMaxShare: 0.05,
  minWindows: 30,
});

export type FlowDay = { date: string; net: number; assets: number | null };
export type Row = { day: string; x: number; pct: number; r: Record<number, number | null>; past5: number | null };

const DAY = 86_400_000;
export const addDays = (d: string, k: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + k * DAY).toISOString().slice(0, 10);

/** The share of `prev` below x (ties count a half). */
export function pctBelow(prev: readonly number[], x: number): number {
  let below = 0;
  let eq = 0;
  for (const v of prev) {
    if (v < x) below++;
    else if (v === x) eq++;
  }
  return (below + eq / 2) / prev.length;
}

/**
 * The signal rows. `close(day)` is the Coinbase close of UTC day `day` (the candle that ends at 00:00 UTC of the next
 * day), or null. x_D = sum of the 5 file sessions to D / assets on D; entry at close(D+1); r_h = ln(close(D+1+h) / close(D+1)).
 */
export function signalRows(flows: readonly FlowDay[], close: (day: string) => number | null): { rows: Row[]; skipped: { noAssets: number; warmup: number; noEntry: number } } {
  const R = FLOWS_RULE;
  const days = [...flows].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date) && Number.isFinite(d.net)).sort((a, b) => a.date.localeCompare(b.date));
  const xs: Array<{ day: string; x: number }> = [];
  let noAssets = 0;
  for (let i = R.sumSessions - 1; i < days.length; i++) {
    const a = days[i].assets;
    if (a == null || !Number.isFinite(a) || a <= 0) {
      noAssets++;
      continue;
    }
    let s = 0;
    for (let j = i - R.sumSessions + 1; j <= i; j++) s += days[j].net;
    xs.push({ day: days[i].date, x: s / a });
  }
  const rows: Row[] = [];
  let warmup = 0;
  let noEntry = 0;
  for (let i = 0; i < xs.length; i++) {
    if (i < R.pctWindow) {
      warmup++;
      continue;
    }
    const prev = xs.slice(i - R.pctWindow, i).map((v) => v.x);
    const d = xs[i].day;
    const entryDay = addDays(d, 1);
    const entry = close(entryDay);
    if (entry == null || !(entry > 0)) {
      noEntry++;
      continue;
    }
    const r: Record<number, number | null> = {};
    for (const h of R.horizons) {
      const exit = close(addDays(entryDay, h));
      r[h] = exit != null && exit > 0 ? Math.log(exit / entry) : null;
    }
    const c0 = close(d);
    const c5 = close(addDays(d, -5));
    rows.push({ day: d, x: xs[i].x, pct: pctBelow(prev, xs[i].x), r, past5: c0 != null && c5 != null && c0 > 0 && c5 > 0 ? Math.log(c0 / c5) : null });
  }
  return { rows, skipped: { noAssets, warmup, noEntry } };
}

/** Ranks 1..n with ties averaged. */
export function ranks(v: readonly number[]): number[] {
  const idx = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(v.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const r = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) out[idx[k][1]] = r;
    i = j + 1;
  }
  return out;
}

const mean = (v: readonly number[]) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN);

/** The products of the two rank z-scores, in day order; their mean is the Spearman IC (population z). */
export function rankProducts(x: readonly number[], y: readonly number[]): number[] {
  const rx = ranks(x);
  const ry = ranks(y);
  const z = (r: number[]) => {
    const m = mean(r);
    const s = Math.sqrt(mean(r.map((v) => (v - m) ** 2)));
    return r.map((v) => (s > 0 ? (v - m) / s : 0));
  };
  const zx = z(rx);
  const zy = z(ry);
  return zx.map((v, i) => v * zy[i]);
}

export const icOf = (x: readonly number[], y: readonly number[]): number | null => (x.length >= 3 ? mean(rankProducts(x, y)) : null);

/** Greedy count of non-overlapping h-day windows starting on usable days. */
export function windowsOf(days: readonly string[], h: number): number {
  let n = 0;
  let next = "";
  for (const d of [...days].sort()) {
    if (d >= next) {
      n++;
      next = addDays(d, h);
    }
  }
  return n;
}

/** One-sided p of a z (standard normal upper tail), for the whole-register BH family. */
export function pOfZ(z: number): number {
  // Abramowitz and Stegun 26.2.17.
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI);
  const q = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? q : 1 - q;
}

export type Cell = {
  h: number;
  n: number;
  windows: number;
  ic: number | null;
  t: number | null;
  halves: [number | null, number | null];
  top: { n: number; mean: number | null };
  all: number | null;
  placeboShare: number | null;
  p: number | null;
  checks: { t: boolean; halves: boolean; top: boolean; placebo: boolean; enough: boolean };
  verdict: "PASS" | "NO EDGE" | "TOO FEW TO TELL";
};

export function judgeCell(rows: readonly Row[], h: number): Cell {
  const R = FLOWS_RULE;
  const use = rows.filter((r) => r.r[h] != null);
  const x = use.map((r) => r.x);
  const y = use.map((r) => r.r[h] as number);
  const n = use.length;
  const windows = windowsOf(use.map((r) => r.day), h);
  const prod = n >= 3 ? rankProducts(x, y) : [];
  const ic = n >= 3 ? mean(prod) : null;
  const t = n >= 3 ? nwT(prod, h) : null;
  const mid = Math.floor(n / 2);
  const halves: [number | null, number | null] = [icOf(x.slice(0, mid), y.slice(0, mid)), icOf(x.slice(mid), y.slice(mid))];
  const topRows = use.filter((r) => r.pct >= R.topPct);
  const top = { n: topRows.length, mean: topRows.length ? mean(topRows.map((r) => r.r[h] as number)) - R.cost : null };
  const all = n ? mean(y) : null;
  let placeboShare: number | null = null;
  if (t != null && n > 2 * R.minShift) {
    const rng = mulberry32(R.placeboSeed + h);
    let hits = 0;
    for (let k = 0; k < R.placeboDraws; k++) {
      const s = R.minShift + Math.floor(rng() * (n - 2 * R.minShift + 1));
      const xs = x.map((_, i) => x[(i + s) % n]);
      const tk = nwT(rankProducts(xs, y), h);
      if (tk != null && tk >= t) hits++;
    }
    placeboShare = hits / R.placeboDraws;
  }
  const checks = {
    t: t != null && t >= R.passT,
    halves: halves[0] != null && halves[1] != null && halves[0] > 0 && halves[1] > 0,
    top: top.mean != null && all != null && top.mean > all,
    placebo: placeboShare != null && placeboShare <= R.placeboMaxShare,
    enough: windows >= R.minWindows,
  };
  const verdict = !checks.enough ? "TOO FEW TO TELL" : checks.t && checks.halves && checks.top && checks.placebo ? "PASS" : "NO EDGE";
  return { h, n, windows, ic, t, halves, top, all, placeboShare, p: t == null ? null : pOfZ(t), checks, verdict };
}

export type FlowsVerdict = "passed" | "passed in part" | "did not pass" | "too few to tell";

export function verdictOf(cells: readonly Cell[]): FlowsVerdict {
  const h5 = cells.find((c) => c.h === 5);
  const h20 = cells.find((c) => c.h === 20);
  if (h5?.verdict === "PASS") return "passed";
  if (h20?.verdict === "PASS") return "passed in part";
  if (h5?.verdict === "TOO FEW TO TELL") return "too few to tell";
  return "did not pass";
}

/** Described only: the IC of x against the past 5 days' return (do flows chase the price?), and H5's IC by year. */
export function described(rows: readonly Row[]): { chase: { n: number; ic: number | null }; byYear: Array<{ year: string; n: number; ic: number | null }> } {
  const c = rows.filter((r) => r.past5 != null);
  const years = [...new Set(rows.map((r) => r.day.slice(0, 4)))].sort();
  return {
    chase: { n: c.length, ic: icOf(c.map((r) => r.x), c.map((r) => r.past5 as number)) },
    byYear: years.map((year) => {
      const u = rows.filter((r) => r.day.startsWith(year) && r.r[5] != null);
      return { year, n: u.length, ic: icOf(u.map((r) => r.x), u.map((r) => r.r[5] as number)) };
    }),
  };
}
