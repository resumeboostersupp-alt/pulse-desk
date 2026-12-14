/**
 * The scorers of the two Bollinger squeeze tests registered 2026-12-14 before any outcome (research/register.json
 * 2026-12-14-bb-squeeze-expansion-history and 2026-12-14-bb-squeeze-direction-history; bbsqueeze stage b). Pure: no
 * file, network or clock. scripts/backtest-bb-squeeze.mjs feeds them the cached daily bars; it is meant to run in a
 * GitHub Actions job, never on the builders' Mac. Every rule below is the entry's; a change is a new entry.
 *
 * Choices the entries left to the code, fixed here before any outcome was computed:
 * - A stock's sessions are its own bars (parseYahooBars); "t+h" in the expansion test is SPY's h-th session after t,
 *   looked up in the stock's bars by date (missing: the stock-date is left out). In the direction test, t+1 and
 *   t+1+H are the stock's own next bars, and SPY is read on those same dates (missing: the trade is dropped).
 * - Deciles of sigma: rank among the date's labelled eligible stocks, decile = floor(10 x rank / n).
 * - The direction test's overlap rule counts sessions on the stock's own bars, per kind (filtered, unfiltered).
 * - The random-entry baseline draws, for each filtered trade, one eligible stock on the same signal date (not the
 *   trade's own) whose window is covered, up to 5 tries; 200 draws, seed 20261214.
 */
import { bollinger, bollingerWidthPercentile, sma } from "./indicators.ts";
import { benjaminiHochberg, mulberry32, neweyWestT, normCdf } from "./harness.ts";
import { isoWeek } from "./swing-rules.ts";

export const EXPANSION_ID = "2026-12-14-bb-squeeze-expansion-history";
export const DIRECTION_ID = "2026-12-14-bb-squeeze-direction-history";
export const DEV_END = "2024-11-29";
export const HELD_START = "2024-12-02";
export const CUTOFF = "2026-12-01";
export const HORIZONS = [5, 10, 20] as const;
export const HOLD = 10;
export const HOLD_REPORTED = 20;
export const SEED = 20261214;
export const DRAWS = 200;
const MIN_BARS = 271;
const COST = 0.005;
const NW_LAG = 2;

export type Bars = { days: string[]; open: number[]; high: number[]; low: number[]; close: number[]; volume: number[] | null };
export type Split = "dev" | "held";

/** Everything the two tests read from one stock, computed once from bars up to each session only. */
export type Prepared = {
  s: string;
  days: string[];
  c: number[];
  at: Map<string, number>;
  upper: Array<number | null>;
  pct: Array<number | null>;
  sma50: Array<number | null>;
  sigma: Array<number | null>;
  eligible: boolean[];
};

export function prepare(s: string, bars: Bars): Prepared {
  const c = bars.close;
  const n = c.length;
  const b = bollinger(c, 20, 2);
  const pct = bollingerWidthPercentile(c, 20, 2, 250, 250);
  const sma50 = sma(c, 50);
  const sigma: Array<number | null> = new Array(n).fill(null);
  for (let i = 20; i < n; i++) {
    let m = 0;
    const r: number[] = [];
    for (let j = i - 19; j <= i; j++) r.push(Math.log(c[j] / c[j - 1]));
    for (const x of r) m += x;
    m /= 20;
    let v = 0;
    for (const x of r) v += (x - m) ** 2;
    sigma[i] = Math.sqrt(v / 20);
  }
  // The last session with a close-to-close move over 30%: a jump inside t-270..t makes t ineligible.
  const eligible: boolean[] = new Array(n).fill(false);
  let lastJump = -Infinity;
  let dv = 0;
  const vol = bars.volume;
  for (let i = 0; i < n; i++) {
    if (i > 0 && c[i - 1] > 0 && Math.abs(c[i] / c[i - 1] - 1) > 0.3) lastJump = i;
    dv += c[i] * (vol?.[i] ?? 0);
    if (i >= 20) dv -= c[i - 20] * (vol?.[i - 20] ?? 0);
    const dv20 = i >= 19 ? dv / 20 : 0;
    eligible[i] = i + 1 >= MIN_BARS && c[i] >= 5 && dv20 >= 20e6 && lastJump < i - 270 && pct[i] != null && sigma[i] != null && sigma[i]! > 0;
  }
  return { s, days: bars.days, c, at: new Map(bars.days.map((d, i) => [d, i])), upper: b.upper, pct, sma50, sigma, eligible };
}

const splitOf = (signal: string, end: string): Split | null => (signal <= DEV_END ? "dev" : signal >= HELD_START && end <= CUTOFF ? "held" : null);
const pOne = (t: number | null) => (t == null || !Number.isFinite(t) ? 1 : 1 - normCdf(t));

// ---------------------------------------------------------------- expansion

export type ExpansionSplit = { dates: number; squeeze: number; other: number; cells: number; meanD: number | null; t: number | null; ratio: number | null; unscaledSqueeze: number | null; unscaledOther: number | null; byYear: Record<string, { dates: number; meanD: number | null }> };
export type ExpansionResult = { h: number; dev: ExpansionSplit; held: ExpansionSplit; pHeld: number };

export function expansion(stocks: readonly Prepared[], spyDays: readonly string[], h: number): ExpansionResult {
  type Acc = { D: number[]; years: Map<string, number[]>; sq: number; ot: number; cells: number; sumSq: number; nSq: number; sumOt: number; nOt: number; uSq: number; uOt: number };
  const acc = (): Acc => ({ D: [], years: new Map(), sq: 0, ot: 0, cells: 0, sumSq: 0, nSq: 0, sumOt: 0, nOt: 0, uSq: 0, uOt: 0 });
  const out: Record<Split, Acc> = { dev: acc(), held: acc() };
  for (let k = MIN_BARS - 1; k + h < spyDays.length; k += h) {
    const day = spyDays[k];
    const split = splitOf(day, spyDays[k + h]);
    if (!split) continue;
    const rows: Array<{ sigma: number; sq: boolean; a: number; u: number }> = [];
    for (const p of stocks) {
      const i = p.at.get(day);
      if (i == null || !p.eligible[i]) continue;
      const j = p.at.get(spyDays[k + h]);
      if (j == null) continue;
      const u = Math.abs(Math.log(p.c[j] / p.c[i]));
      rows.push({ sigma: p.sigma[i]!, sq: p.pct[i]! <= 0.2, a: u / (p.sigma[i]! * Math.sqrt(h)), u });
    }
    if (rows.length < 10) continue;
    const order = rows.map((r, i) => [r.sigma, i] as const).sort((a, b) => a[0] - b[0]);
    const dec = new Array<number>(rows.length);
    order.forEach(([, i], rank) => (dec[i] = Math.floor((10 * rank) / rows.length)));
    let wSum = 0, dSum = 0;
    const o = out[split];
    for (let d = 0; d < 10; d++) {
      const sq = rows.filter((r, i) => dec[i] === d && r.sq);
      const ot = rows.filter((r, i) => dec[i] === d && !r.sq);
      if (!sq.length || !ot.length) continue;
      const mSq = sq.reduce((s, r) => s + r.a, 0) / sq.length;
      const mOt = ot.reduce((s, r) => s + r.a, 0) / ot.length;
      dSum += sq.length * (mSq - mOt);
      wSum += sq.length;
      o.cells++;
      o.sq += sq.length;
      o.ot += ot.length;
      o.sumSq += sq.reduce((s, r) => s + r.a, 0);
      o.nSq += sq.length;
      o.sumOt += ot.reduce((s, r) => s + r.a, 0);
      o.nOt += ot.length;
      o.uSq += sq.reduce((s, r) => s + r.u, 0);
      o.uOt += ot.reduce((s, r) => s + r.u, 0);
    }
    if (!wSum) continue;
    const D = dSum / wSum;
    o.D.push(D);
    const y = day.slice(0, 4);
    o.years.set(y, [...(o.years.get(y) ?? []), D]);
  }
  const fin = (o: Acc): ExpansionSplit => {
    const nw = o.D.length ? neweyWestT(o.D, NW_LAG) : null;
    return {
      dates: o.D.length,
      squeeze: o.sq,
      other: o.ot,
      cells: o.cells,
      meanD: nw ? nw.mean : null,
      t: nw?.t ?? null,
      ratio: o.nSq && o.nOt && o.sumOt > 0 ? o.sumSq / o.nSq / (o.sumOt / o.nOt) : null,
      unscaledSqueeze: o.nSq ? o.uSq / o.nSq : null,
      unscaledOther: o.nOt ? o.uOt / o.nOt : null,
      byYear: Object.fromEntries([...o.years].map(([y, xs]) => [y, { dates: xs.length, meanD: xs.reduce((s, x) => s + x, 0) / xs.length }])),
    };
  };
  const dev = fin(out.dev);
  const held = fin(out.held);
  return { h, dev, held, pHeld: pOne(held.t) };
}

/** The expansion entry's bar for one horizon (before the family's Benjamini-Hochberg step). */
export const expansionClears = (r: ExpansionResult) => r.dev.meanD != null && r.dev.meanD > 0 && (r.dev.t ?? 0) >= 2 && r.held.meanD != null && r.held.meanD > 0 && (r.held.t ?? 0) >= 2 && (r.held.ratio ?? 0) >= 1.05;

// ---------------------------------------------------------------- direction

export type Trade = { s: string; day: string; entryDay: string; exitDay: string; net: number; excess: number; filtered: boolean; spyUp: boolean | null };

/** Every break-up trade (filtered and unfiltered kinds, each with its own overlap rule) for a hold of `hold` bars. */
export function breakupTrades(p: Prepared, spy: ReadonlyMap<string, number>, spy200: ReadonlyMap<string, boolean>, hold: number): Trade[] {
  const out: Trade[] = [];
  let lastAny = -Infinity;
  let lastFiltered = -Infinity;
  const c = p.c;
  for (let i = MIN_BARS - 1; i + 1 + hold < c.length; i++) {
    if (!p.eligible[i]) continue;
    const up = p.upper[i];
    const upPrev = p.upper[i - 1];
    if (up == null || upPrev == null || !(c[i] > up) || !(c[i - 1] <= upPrev)) continue;
    let was = false;
    for (let s = i - 5; s <= i - 1; s++) if (p.pct[s] != null && p.pct[s]! <= 0.2) was = true;
    if (!was) continue;
    const s0 = spy.get(p.days[i]);
    const s63 = spy.get(p.days[i - 63]);
    const rs = s0 != null && s63 != null ? c[i] / c[i - 63] - 1 - (s0 / s63 - 1) : null;
    const filtered = p.sma50[i] != null && c[i] > p.sma50[i]! && rs != null && rs > 0;
    const entryDay = p.days[i + 1];
    const exitDay = p.days[i + 1 + hold];
    const sIn = spy.get(entryDay);
    const sOut = spy.get(exitDay);
    if (sIn == null || sOut == null) continue;
    const net = c[i + 1 + hold] / c[i + 1] - 1 - COST;
    const trade: Trade = { s: p.s, day: p.days[i], entryDay, exitDay, net, excess: net - (sOut / sIn - 1), filtered, spyUp: spy200.get(p.days[i]) ?? null };
    // The unfiltered kind: every break-up, one per 10 sessions; the filtered kind: its own 10-session rule.
    if (i - lastAny >= 10) {
      out.push({ ...trade, filtered: false });
      lastAny = i;
    }
    if (filtered && i - lastFiltered >= 10) {
      out.push(trade);
      lastFiltered = i;
    }
  }
  return out;
}

export type WeekStats = { trades: number; weeks: number; hit: number | null; meanNet: number | null; meanExcess: number | null; weeklyMean: number | null; t: number | null; worstRun: number | null };

export function weekly(trades: readonly Trade[]): { stats: WeekStats; byWeek: Map<string, number> } {
  const by = new Map<string, number[]>();
  for (const tr of trades) by.set(isoWeek(tr.day), [...(by.get(isoWeek(tr.day)) ?? []), tr.excess]);
  const weeks = [...by.keys()].sort();
  const series = weeks.map((w) => by.get(w)!.reduce((s, x) => s + x, 0) / by.get(w)!.length);
  const nw = series.length ? neweyWestT(series, NW_LAG) : null;
  let run = 0, peak = 0, worst = 0;
  for (const x of series) {
    run += x;
    peak = Math.max(peak, run);
    worst = Math.min(worst, run - peak);
  }
  const n = trades.length;
  return {
    stats: {
      trades: n,
      weeks: series.length,
      hit: n ? trades.filter((t) => t.net > 0).length / n : null,
      meanNet: n ? trades.reduce((s, t) => s + t.net, 0) / n : null,
      meanExcess: n ? trades.reduce((s, t) => s + t.excess, 0) / n : null,
      weeklyMean: nw ? nw.mean : null,
      t: nw?.t ?? null,
      worstRun: series.length ? worst : null,
    },
    byWeek: new Map(weeks.map((w, i) => [w, series[i]])),
  };
}

export type DirectionSplit = { filtered: WeekStats; unfiltered: WeekStats; diff: { weeks: number; mean: number | null; t: number | null }; random: { mean: number | null; shareAtOrAbove: number | null }; byYear: Record<string, WeekStats>; byRegime: { spyAbove200: WeekStats; spyBelow200: WeekStats } };

export function directionSplit(trades: readonly Trade[], random: { means: number[] } | null): DirectionSplit {
  const f = trades.filter((t) => t.filtered);
  const u = trades.filter((t) => !t.filtered);
  const wf = weekly(f);
  const wu = weekly(u);
  const diffs = [...wf.byWeek].filter(([w]) => wu.byWeek.has(w)).map(([w, x]) => x - wu.byWeek.get(w)!);
  const nw = diffs.length ? neweyWestT(diffs, NW_LAG) : null;
  const years = [...new Set(f.map((t) => t.day.slice(0, 4)))].sort();
  const actual = wf.stats.meanExcess;
  return {
    filtered: wf.stats,
    unfiltered: wu.stats,
    diff: { weeks: diffs.length, mean: nw ? nw.mean : null, t: nw?.t ?? null },
    random: random && random.means.length ? { mean: random.means.reduce((s, x) => s + x, 0) / random.means.length, shareAtOrAbove: actual == null ? null : random.means.filter((m) => m >= actual).length / random.means.length } : { mean: null, shareAtOrAbove: null },
    byYear: Object.fromEntries(years.map((y) => [y, weekly(f.filter((t) => t.day.startsWith(y))).stats])),
    byRegime: { spyAbove200: weekly(f.filter((t) => t.spyUp === true)).stats, spyBelow200: weekly(f.filter((t) => t.spyUp === false)).stats },
  };
}

/** The random-entry baseline: per draw, the mean excess of one same-date stand-in for each filtered trade. */
export function randomDraws(filtered: readonly Trade[], stocks: readonly Prepared[], spy: ReadonlyMap<string, number>, hold: number, draws = DRAWS, seed = SEED): { means: number[] } {
  const rnd = mulberry32(seed);
  const byDay = new Map<string, Prepared[]>();
  for (const tr of filtered) if (!byDay.has(tr.day)) byDay.set(tr.day, stocks.filter((p) => { const i = p.at.get(tr.day); return i != null && p.eligible[i]; }));
  const means: number[] = [];
  for (let d = 0; d < draws; d++) {
    let sum = 0, n = 0;
    for (const tr of filtered) {
      const pool = (byDay.get(tr.day) ?? []).filter((p) => p.s !== tr.s);
      for (let tries = 0; tries < 5 && pool.length; tries++) {
        const p = pool[Math.floor(rnd() * pool.length)];
        const i = p.at.get(tr.day)!;
        if (i + 1 + hold >= p.c.length) continue;
        const sIn = spy.get(p.days[i + 1]);
        const sOut = spy.get(p.days[i + 1 + hold]);
        if (sIn == null || sOut == null) continue;
        sum += p.c[i + 1 + hold] / p.c[i + 1] - 1 - COST - (sOut / sIn - 1);
        n++;
        break;
      }
    }
    if (n) means.push(sum / n);
  }
  return { means };
}

export type DirectionResult = { hold: number; dev: DirectionSplit; held: DirectionSplit; pHeld: number };

export function direction(stocks: readonly Prepared[], spyDays: readonly string[], spyClose: readonly number[], hold: number, draws = DRAWS): DirectionResult {
  const spy = new Map(spyDays.map((d, i) => [d, spyClose[i]]));
  const s200 = sma(spyClose, 200);
  const spy200 = new Map(spyDays.map((d, i) => [d, s200[i] == null ? null : spyClose[i] > s200[i]!] as const).filter((x): x is [string, boolean] => x[1] != null));
  const all = stocks.flatMap((p) => breakupTrades(p, spy, spy200, hold));
  const bySplit = (sp: Split) => all.filter((t) => splitOf(t.day, t.exitDay) === sp);
  const dev = bySplit("dev");
  const held = bySplit("held");
  const res = {
    hold,
    dev: directionSplit(dev, draws ? randomDraws(dev.filter((t) => t.filtered), stocks, spy, hold, draws) : null),
    held: directionSplit(held, draws ? randomDraws(held.filter((t) => t.filtered), stocks, spy, hold, draws, SEED + 1) : null),
  };
  return { ...res, pHeld: pOne(res.held.filtered.t) };
}

/** The direction entry's bar at H = 10 (before the family's Benjamini-Hochberg step). */
export const directionClears = (r: DirectionResult) =>
  (r.dev.filtered.weeklyMean ?? 0) > 0 && (r.dev.filtered.t ?? 0) >= 2 && (r.held.filtered.weeklyMean ?? 0) > 0 && (r.held.filtered.t ?? 0) >= 2 && (r.held.diff.mean ?? 0) > 0 && (r.held.diff.t ?? 0) >= 1;

/** The family's verdicts: each judged member clears its own bar AND survives BH at q = 0.10 over the four held-out p values. */
export function verdicts(exp: readonly ExpansionResult[], dir: DirectionResult): { id: string; member: string; clears: boolean; pHeld: number; pAdj: number; pass: boolean }[] {
  const members = [...exp.map((r) => ({ id: EXPANSION_ID, member: `h=${r.h}`, clears: expansionClears(r), pHeld: r.pHeld })), { id: DIRECTION_ID, member: `H=${dir.hold}`, clears: directionClears(dir), pHeld: dir.pHeld }];
  const bh = benjaminiHochberg(members.map((m) => m.pHeld), 0.1);
  return members.map((m, i) => ({ ...m, pAdj: bh.adjusted[i], pass: m.clears && bh.survives[i] }));
}
