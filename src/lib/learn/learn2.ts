// learn2 (owner 2026-12-19: "We need to be as reliable as possible with our predictions"; "be thoughtful on each
// upgrade providing value"): the trade-less winners and losers test's pure parts. Register
// 2026-12-19-learn2-wl-trade-less-history fixes every number here; scripts/learn2-wl.mjs (GitHub Actions only) runs it.
// No I/O, no server or network imports.

export const TRADE_LESS_ID = "2026-12-19-learn2-wl-trade-less-history";
export const A2_RERUN_ID = "2026-12-19-learn2-a2-rerun-fixed-export";

/** A2's inputs with a positive selection-period permutation importance at 20 sessions (register: inputs.kept). */
export const INPUTS = [
  "mom12_1", "beta120", "riskMom", "sma200gap", "idio120", "sma50gap", "rsi14", "vol60", "mom6_1", "rel63", "earnDrift",
  "indRel63", "earnAge", "hi52", "lo52", "max21",
] as const;
export const DROPPED_MARKET = ["rgSpy63", "rgSpyVol20", "rgCredit", "rgRates"] as const;

export const L2 = {
  horizons: [60, 120] as const,
  badPrintMove: Math.log(1.25),
  badPrintBack: 0.05,
  splitMove: 1.6,
  splitNear: 0.05,
  splitWindow: 2,
  crossMedian: 0.02,
  crossBig: 0.1,
  crossBigShare: 0.01,
  top: 0.1,
  keep: 1 / 3,
  monthlyEvery: 4,
  lagH: 12,
  lagM: 3,
  minPeriodsH: 150,
  minPeriodsM: 36,
  regimeMinH: 80,
  regimeMinM: 20,
} as const;

/** Round-trip cost: the largest of 0.5%, 1% under $5, 1% under $5M median dollar volume, 0.75% under $20M. */
export function costRT(close: number, dvol: number): number {
  let c = 0.005;
  if (close < 5) c = Math.max(c, 0.01);
  if (!(dvol >= 5e6)) c = Math.max(c, 0.01);
  else if (dvol < 2e7) c = Math.max(c, 0.0075);
  return c;
}

/** S1: does a second source agree with the first on the days both hold. */
export function crossSourceAgree(a: { d: readonly string[]; c: ArrayLike<number> }, b: { d: readonly string[]; c: ArrayLike<number> }): { common: number; median: number | null; bigShare: number | null; agree: boolean } {
  const at = new Map<string, number>();
  a.d.forEach((d, i) => at.set(d, a.c[i]));
  const dev: number[] = [];
  b.d.forEach((d, i) => {
    const x = at.get(d);
    if (x != null && x > 0 && b.c[i] > 0) dev.push(Math.abs(x / b.c[i] - 1));
  });
  if (!dev.length) return { common: 0, median: null, bigShare: null, agree: false };
  dev.sort((p, q) => p - q);
  const median = dev.length % 2 ? dev[(dev.length - 1) / 2] : (dev[dev.length / 2 - 1] + dev[dev.length / 2]) / 2;
  const bigShare = dev.filter((x) => x > L2.crossBig).length / dev.length;
  return { common: dev.length, median, bigShare, agree: median <= L2.crossMedian && bigShare <= L2.crossBigShare };
}

/** Is r (or 1/r) within 5% of a whole number from 2 to 50. */
export function splitLike(r: number): boolean {
  const x = r >= 1 ? r : 1 / r;
  const k = Math.round(x);
  return k >= 2 && k <= 50 && Math.abs(x / k - 1) <= L2.splitNear;
}

export type Screened = { keep: number[]; badPrints: number[]; cutAt: number | null; extremeKept: number[] };

/**
 * S2 and S3 on one series' closes (oldest first). `split[i]` is true when a split is stored on day i. Returns the
 * indices kept (in order), the bad prints removed, the cut day (index into the original series) and the extreme days kept.
 */
export function screenSeries(c: ArrayLike<number>, split: ArrayLike<boolean> | null): Screened {
  const n = c.length;
  const drop = new Set<number>();
  const badPrints: number[] = [];
  // S2: one pass in time order; a removed close is skipped as the "previous" close.
  let prev = 0;
  for (let i = 1; i < n - 1; i++) {
    const a = c[prev], x = c[i], b = c[i + 1];
    if (!(a > 0 && x > 0 && b > 0)) { prev = i; continue; }
    const up = Math.log(x / a), back = Math.log(b / x);
    if (Math.abs(up) >= L2.badPrintMove && Math.sign(back) === -Math.sign(up) && Math.abs(b / a - 1) <= L2.badPrintBack) {
      drop.add(i); badPrints.push(i);
      continue;
    }
    prev = i;
  }
  const kept = Array.from({ length: n }, (_, i) => i).filter((i) => !drop.has(i));
  // S3: split errors cut the series; other extremes are kept and counted.
  const near = (i: number) => {
    if (!split) return false;
    for (let j = Math.max(0, i - L2.splitWindow); j <= Math.min(n - 1, i + L2.splitWindow); j++) if (split[j]) return true;
    return false;
  };
  let cutPos: number | null = null;
  const extremeKept: number[] = [];
  const cuts: number[] = [];
  for (let q = 1; q < kept.length; q++) {
    const i = kept[q], r = c[i] / c[kept[q - 1]];
    if (!(Math.max(r, 1 / r) >= L2.splitMove)) continue;
    if (!near(i) && splitLike(r)) cuts.push(q);
    else if (!near(i)) extremeKept.push(i);
  }
  let keep = kept;
  if (cuts.length) {
    // Keep the longest stretch between cuts.
    const bounds = [0, ...cuts, kept.length];
    let best = 0;
    for (let z = 1; z < bounds.length - 1; z++) if (bounds[z + 1] - bounds[z] > bounds[best + 1] - bounds[best]) best = z;
    keep = kept.slice(bounds[best], bounds[best + 1]);
    cutPos = kept[cuts[0]];
  }
  return { keep, badPrints, cutAt: cutPos, extremeKept: extremeKept.filter((i) => keep.includes(i)) };
}

export type Pick = { s: number; score: number; cost: number };
export type Check = { m: number; picks: readonly Pick[] };
export type Period = { m0: number; m1: number; held: number; gross: number; cost: number; net: number; entries: number; exits: number };

/**
 * One arm's portfolio over the check dates (ascending). rule "H": enter the top tenth, keep while inside the top third;
 * rule "M": hold exactly the top tenth at every check given (the caller passes every 4th date). `ret(s, m0, m1)` is a
 * held name's return, `spy(m0, m1)` SPY's; side BUY earns the excess, SELL minus it. Trades pay half their round trip.
 */
export function simulate(checks: readonly Check[], rule: "H" | "M", side: "BUY" | "SELL", ret: (s: number, m0: number, m1: number) => number, spy: (m0: number, m1: number) => number): Period[] {
  const out: Period[] = [];
  let held = new Map<number, number>(); // s -> its round-trip cost
  for (let q = 0; q < checks.length; q++) {
    const { m, picks } = checks[q];
    const sorted = [...picks].sort((a, b) => b.score - a.score);
    const nTop = Math.max(1, Math.floor(sorted.length * L2.top));
    const nKeep = Math.max(nTop, Math.floor(sorted.length * L2.keep));
    const top = new Map(sorted.slice(0, nTop).map((p) => [p.s, p.cost]));
    const keepSet = new Set(sorted.slice(0, nKeep).map((p) => p.s));
    const before = held.size;
    let next: Map<number, number>;
    if (rule === "M") next = top;
    else {
      next = new Map([...held].filter(([s]) => keepSet.has(s)));
      for (const [s, c] of top) if (!next.has(s)) next.set(s, c);
    }
    // exits: weight 1/before each; entries: weight 1/after each
    let exitCost = 0, exits = 0, entryCost = 0, entries = 0;
    for (const [s, c] of held) if (!next.has(s)) { exitCost += c / 2; exits++; }
    for (const [s, c] of next) if (!held.has(s)) { entryCost += c / 2; entries++; }
    // This check's trades are charged to the period that starts here.
    const tradeCost = (before ? exitCost / before : 0) + (next.size ? entryCost / next.size : 0);
    held = next;
    if (q + 1 >= checks.length) break;
    const m1 = checks[q + 1].m;
    let g = 0, k = 0;
    for (const s of held.keys()) { const r = ret(s, m, m1); if (Number.isFinite(r)) { g += r; k++; } }
    const ex = (k ? g / k : 0) - spy(m, m1);
    const gross = side === "BUY" ? ex : -ex;
    out.push({ m0: m, m1, held: held.size, gross, cost: tradeCost, net: gross - tradeCost, entries, exits });
  }
  return out;
}

export type ArmStats = { periods: number; mean: number | null; t: number | null; annual: number | null; grossMean: number | null; costMean: number | null; turnoverYear: number | null; held: number | null };

/** Newey-West mean and t (the same arithmetic as wl-model.ts neweyWest, kept here so this file has no imports). */
export function nw(xs: readonly number[], lag: number): { mean: number; t: number } {
  const n = xs.length;
  if (n < 3) return { mean: n ? xs.reduce((a, b) => a + b, 0) / n : NaN, t: NaN };
  const mu = xs.reduce((a, b) => a + b, 0) / n;
  const d = xs.map((x) => x - mu);
  let s = d.reduce((a, b) => a + b * b, 0) / n;
  for (let k = 1; k <= Math.min(lag, n - 1); k++) {
    let c = 0;
    for (let i = k; i < n; i++) c += d[i] * d[i - k];
    s += 2 * (1 - k / (lag + 1)) * (c / n);
  }
  const se = Math.sqrt(Math.max(s, 0) / n);
  return { mean: mu, t: se > 0 ? mu / se : NaN };
}

export function armStats(periods: readonly Period[], lag: number, sessionsPerPeriod: number): ArmStats {
  if (!periods.length) return { periods: 0, mean: null, t: null, annual: null, grossMean: null, costMean: null, turnoverYear: null, held: null };
  const r = nw(periods.map((p) => p.net), lag);
  const mean = (f: (p: Period) => number) => periods.reduce((a, p) => a + f(p), 0) / periods.length;
  const perYear = 252 / sessionsPerPeriod;
  return {
    periods: periods.length,
    mean: r.mean,
    t: Number.isFinite(r.t) ? r.t : null,
    annual: r.mean * perYear,
    grossMean: mean((p) => p.gross),
    costMean: mean((p) => p.cost),
    turnoverYear: mean((p) => (p.held ? p.entries / p.held : 0)) * perYear,
    held: mean((p) => p.held),
  };
}

/** An arm's pass (rules 1-3; Holm is applied across arms by the caller). */
export function armPasses(s: ArmStats, rule: "H" | "M", modelOk: boolean): boolean {
  return modelOk && s.mean != null && s.mean > 0 && (s.t ?? -Infinity) >= 2 && s.periods >= (rule === "H" ? L2.minPeriodsH : L2.minPeriodsM);
}

/** Winsorized copy at the 1st and 99th percentiles of the values themselves. */
export function winsorize(xs: readonly number[]): { lo: number; hi: number; out: number[] } {
  const s = [...xs].filter(Number.isFinite).sort((a, b) => a - b);
  if (!s.length) return { lo: NaN, hi: NaN, out: [...xs] };
  const lo = s[Math.floor(0.01 * (s.length - 1))], hi = s[Math.ceil(0.99 * (s.length - 1))];
  return { lo, hi, out: xs.map((x) => Math.min(hi, Math.max(lo, x))) };
}
