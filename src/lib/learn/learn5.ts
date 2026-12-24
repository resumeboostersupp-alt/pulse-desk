// learn5 stage b: the pure pieces of scripts/learn5.mjs (registers 2026-12-20-learn5-wl-refit-repaired-history,
// -wl-promotion-rule, -chance-recalibration-history and -best-buy-formula, all written before this file). Every number
// here is fixed in those entries; never tuned after a run.
import { fnv1a } from "../signals/forward.ts";
import * as C from "./wl-challengers.ts";

const mean = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r6 = (x: number | null) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);

export const IDS = {
  refit: "2026-12-20-learn5-wl-refit-repaired-history",
  promotion: "2026-12-20-learn5-wl-promotion-rule",
  recal: "2026-12-20-learn5-chance-recalibration-history",
  formula: "2026-12-20-learn5-best-buy-formula",
};
/** Fixed in the register entries; never tuned after a run. */
export const F = {
  grid: [0, 0.25, 0.5, 1] as readonly number[],
  top: 10,
  minPool: 20,
  minReportDates: 40,
  purgeDates: 12,
  vetoShare: 0.1,
  insiderWindow: 63,
  insiderMin: 2,
  barsForRule: 460,
  placeboSeed: 20261220,
  placeboVoidT: 3,
  horizons: [20, 60] as readonly number[],
  holmAlpha: 0.05,
  clip: 0.001,
};


/** Platt scaling: q = 1 / (1 + exp(-(a + b * logit(p)))), fitted by Newton steps on the log loss (no penalty). */
export type Platt = { a: number; b: number };
export function fitPlatt(p: readonly number[], y: readonly number[], clip: number = F.clip): Platt {
  const z = p.map((x) => { const q = Math.min(1 - clip, Math.max(clip, x)); return Math.log(q / (1 - q)); });
  let a = 0, b = 1;
  for (let it = 0; it < 100; it++) {
    let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
    for (let i = 0; i < z.length; i++) {
      const q = 1 / (1 + Math.exp(-(a + b * z[i])));
      const r = q - y[i], w = q * (1 - q);
      g0 += r; g1 += r * z[i]; h00 += w; h01 += w * z[i]; h11 += w * z[i] * z[i];
    }
    const det = h00 * h11 - h01 * h01;
    if (!(Math.abs(det) > 1e-12)) break;
    const da = (h11 * g0 - h01 * g1) / det, db = (h00 * g1 - h01 * g0) / det;
    a -= da; b -= db;
    if (Math.abs(da) + Math.abs(db) < 1e-10) break;
  }
  return { a, b };
}
export const applyPlatt = (m: Platt, p: number, clip: number = F.clip): number => { const q = Math.min(1 - clip, Math.max(clip, p)); return 1 / (1 + Math.exp(-(m.a + m.b * Math.log(q / (1 - q))))); };

/** Expected calibration error, ten equal-width bins weighted by names. */
export function ece(p: readonly number[], y: readonly number[], bins = 10): number {
  const s: number[] = new Array(bins).fill(0), k: number[] = new Array(bins).fill(0), n: number[] = new Array(bins).fill(0);
  p.forEach((x, i) => { const b = Math.min(bins - 1, Math.max(0, Math.floor(x * bins))); s[b] += x; k[b] += y[i]; n[b]++; });
  let e = 0;
  for (let b = 0; b < bins; b++) if (n[b]) e += (n[b] / p.length) * Math.abs(s[b] / n[b] - k[b] / n[b]);
  return e;
}

/** Holm's step-down at alpha: which one-sided p survive. */
export const holm = (ps: readonly number[], alpha: number = F.holmAlpha): boolean[] => C.holm(ps, alpha);

/** The formula's top names on one date: score S = poolRank(chance) + wS * strong + wI * insiders; ties by chance, then symbol. */
export type PoolName = { sym: string; chance: number; strong: number; insiders: number; ex: Record<number, number> };
export type FormulaDate = { day: string; pool: PoolName[] };
export function topOf<T extends PoolName>(pool: readonly T[], wS: number, wI: number, n: number = F.top, sharedRanks = false): Array<T & { S: number }> {
  const byChance = [...pool].sort((a, b) => a.chance - b.chance);
  const rank = new Map<string, number>();
  byChance.forEach((x, i) => rank.set(x.sym, byChance.length > 1 ? i / (byChance.length - 1) : 0.5));
  // ratings2 (amendment 2026-12-21-ratings2-formula-tied-chances): the live record gives equal chances one rank, the mean
  // of those they span. The scored history keeps the ranks it was run with.
  if (sharedRanks) for (let i = 0, j = 0; i < byChance.length; i = j) {
    for (j = i + 1; j < byChance.length && byChance[j].chance === byChance[i].chance;) j++;
    for (let k = i; k < j; k++) rank.set(byChance[k].sym, byChance.length > 1 ? (i + j - 1) / 2 / (byChance.length - 1) : 0.5);
  }
  return [...pool]
    .map((x) => ({ ...x, S: (rank.get(x.sym) ?? 0) + wS * x.strong + wI * x.insiders }))
    .sort((a, b) => b.S - a.S || b.chance - a.chance || (a.sym < b.sym ? -1 : 1))
    .slice(0, n);
}

/** The date's labelled mean of the given names at h (null when none is labelled). */
export const dateMean = (names: readonly PoolName[], h: number): number | null => mean(names.map((x) => x.ex[h]).filter((v) => Number.isFinite(v)));

/** The chosen weight pair on the selection dates (the highest mean top-ten 20-session excess; ties to smaller wS, then wI). */
export function chooseWeights(dates: readonly FormulaDate[], grid: readonly number[] = F.grid): { chosen: { wS: number; wI: number; mean: number | null } | null; tried: Array<{ wS: number; wI: number; dates: number; mean: number | null }> } {
  let best: { wS: number; wI: number; mean: number } | null = null;
  const tried: Array<{ wS: number; wI: number; dates: number; mean: number | null }> = [];
  for (const wS of grid) for (const wI of grid) {
    const per = dates.map((d) => dateMean(topOf(d.pool, wS, wI), 20)).filter((v): v is number => v != null);
    const m = mean(per);
    tried.push({ wS, wI, dates: per.length, mean: r6(m) });
    if (m != null && (best == null || m > best.mean + 1e-12)) best = { wS, wI, mean: m };
  }
  return { chosen: best ? { wS: best.wS, wI: best.wI, mean: r6(best.mean) } : null, tried };
}

/** The placebo's names: the pool's lowest FNV-1a hashes of symbol|day (seed fixed). */
export const placeboOf = <T extends PoolName>(pool: readonly T[], day: string, n: number = F.top): T[] => [...pool].sort((a, b) => fnv1a(`${a.sym}|${day}`, F.placeboSeed) - fnv1a(`${b.sym}|${day}`, F.placeboSeed) || (a.sym < b.sym ? -1 : 1)).slice(0, n);


// ------------------------------------------------------------------ the forward record (2026-12-20-learn5-best-buy-formula)
// The held-out backtest passed at 20 sessions (learn5-results.ts), so the formula's forward record runs: once a session
// the live Best buys pool (tradable BUYs on the session's close) less the likely-laggard list, each with the stock
// model's 20-session chance; scored with the weights the run chose; the top ten and the pool are written once and graded
// 20 and 60 NYSE sessions later on stored closes against SPY after the same costs.
export const FORMULA_KIND = "learn5-formula-day";
export const FORMULA_KIND_AT: Record<number, string> = { 20: "learn5-formula-20", 60: "learn5-formula-60" };
export const FORMULA_CARD_KEY = "learn5-formula-card";
export const FORMULA_JUDGE_ON = "2027-09-30";
export const FORMULA_JUDGE_AT = 60;
export const FORMULA_MIN_SESSIONS = 40;

/** Round trip: 1% under $5, else 0.5% (as the history test and the Screener's records). */
export const formulaCost = (close: number): number => (close < 5 ? 0.01 : 0.005);

export type LiveName = { sym: string; chance: number; strong: number; insiders: number; close: number; /** sig3: [dollar volume, basis] behind its tradable reading (record only). */ liq?: [number | null, string | null] };
export type FormulaDetail = {
  registerId: string; day: string; weights: { wS: number; wI: number }; vetoed: number;
  /** [symbol, score, chance, strong, close], and from sig3 (2026-12-23-sig3-record-liquidity-basis) the dollar volume and basis behind its tradable reading. */
  top: Array<[string, number, number, number, number, ...Array<number | string | null>]>;
  /** [symbol, close]: the placebo's pool (the scored pool after the veto). */
  pool: Array<[string, number]>;
};

/** One session's record, or null when the pool is under the registered minimum. */
export function formulaRecordOf(day: string, pool: readonly LiveName[], weights: { wS: number; wI: number }, vetoed: number): FormulaDetail | null {
  if (pool.length < F.minPool) return null;
  const top = topOf(pool.map((x) => ({ ...x, ex: {} })), weights.wS, weights.wI, F.top, true);
  return {
    registerId: IDS.formula, day, weights, vetoed,
    top: top.map((x) => [x.sym, Math.round(x.S * 1e6) / 1e6, x.chance, x.strong, x.close, ...(x.liq ?? [])]),
    pool: pool.map((x) => [x.sym, x.close]),
  };
}

export type FormulaOutcome = {
  registerId: string; day: string; horizon: number; horizonDay: string; spy: number;
  top: { n: number; mean: number | null; meanBeforeCosts: number | null; hits: number };
  placebo: { n: number; mean: number | null }; unlabelled: number; names: Array<[string, number]>;
  /** sig2: names of the top left unlabelled because a stored split falls between the two closes (2026-12-23-sig2-pack-label-splits). */
  splitUnlabelled?: string[];
};

/** One session at one horizon: each name's return minus SPY's over the same sessions minus its round trip. Placebo: as
 *  many names as the top holds, the pool's lowest FNV-1a hashes of symbol|day (seed 20261220). */
export function gradeFormula(d: FormulaDetail, horizon: number, horizonDay: string, closes: ReadonlyMap<string, [number | null, number | null]>, spyCloses: [number | null, number | null]): FormulaOutcome | null {
  if (!(Number(spyCloses[0]) > 0) || !(Number(spyCloses[1]) > 0)) return null;
  const spy = Number(spyCloses[1]) / Number(spyCloses[0]) - 1;
  const ex = (s: string, c0: number): [number, number] | null => {
    const c = closes.get(s);
    if (!c || !(Number(c[0]) > 0) || !(Number(c[1]) > 0)) return null;
    const before = Number(c[1]) / Number(c[0]) - 1 - spy;
    return [before - formulaCost(c0), before];
  };
  const after: number[] = [], before: number[] = [], names: Array<[string, number]> = [];
  let unlabelled = 0;
  for (const [s, , , , c0] of d.top) {
    const x = ex(s, c0);
    if (!x) { unlabelled++; continue; }
    after.push(x[0]); before.push(x[1]); names.push([s, Math.round(x[0] * 1e6) / 1e6]);
  }
  const pick = placeboOf(d.pool.map(([sym, close]) => ({ sym, close, chance: 0, strong: 0, insiders: 0, ex: {} })), d.day, d.top.length);
  const plac = pick.map((x) => ex(x.sym, x.close)?.[0]).filter((v): v is number => v != null);
  return {
    registerId: IDS.formula, day: d.day, horizon, horizonDay, spy,
    top: { n: after.length, mean: mean(after), meanBeforeCosts: mean(before), hits: after.filter((v) => v > 0).length },
    placebo: { n: plac.length, mean: mean(plac) }, unlabelled, names,
  };
}

export type FormulaCell = { sessions: number; names: number; hitRate: number | null; mean: number | null; t: number | null; placebo: number | null; placeboT: number | null };
export type FormulaCard = {
  registerId: string; written: number; firstDay: string | null; cells: Record<string, FormulaCell>;
  verdict: { verdict: "passed" | "did not pass" | "too few to tell" | "void"; judgedOn: string; why: string } | null;
};

/** One horizon over its graded sessions: the mean of per-session means, Newey-West t with lag horizon - 1. */
export function formulaCellOf(outs: readonly FormulaOutcome[], horizon: number, nwT: (xs: readonly number[], lag: number) => number | null): FormulaCell {
  const live = outs.filter((o) => o.top.n > 0 && o.top.mean != null);
  const xs = live.map((o) => o.top.mean as number);
  const p = outs.filter((o) => o.placebo.n > 0 && o.placebo.mean != null).map((o) => o.placebo.mean as number);
  const names = live.reduce((s, o) => s + o.top.n, 0);
  return { sessions: xs.length, names, hitRate: names ? live.reduce((s, o) => s + o.top.hits, 0) / names : null, mean: mean(xs), t: nwT(xs, horizon - 1), placebo: mean(p), placeboT: nwT(p, horizon - 1) };
}

export const formulaIsDue = (today: string, graded20: number): boolean => today >= FORMULA_JUDGE_ON || graded20 >= FORMULA_JUDGE_AT;

/** Judged once, as registered: void on a placebo |t| of 3 at either horizon; under 40 graded 20-session sessions too few;
 *  passes when the 20-session mean is above 0 with t of 2 or more and its one-sided p survives Holm at 0.05 across the
 *  two horizons, and the 60-session mean is above 0. */
export function judgeFormula(cells: Record<string, FormulaCell>, today: string): NonNullable<FormulaCard["verdict"]> {
  const c20 = cells["20"], c60 = cells["60"];
  if ([c20, c60].some((c) => c && c.placeboT != null && Math.abs(c.placeboT) >= F.placeboVoidT)) return { verdict: "void", judgedOn: today, why: "the random placebo's t reached 3" };
  if (!c20 || c20.sessions < FORMULA_MIN_SESSIONS) return { verdict: "too few to tell", judgedOn: today, why: `${c20?.sessions ?? 0} graded sessions at 20 (40 needed)` };
  const p = [c20, c60].map((c) => (c?.t == null || !Number.isFinite(c.t) ? 1 : C.pUpperNormal(c.t)));
  const keep = holm(p);
  const ok = c20.mean != null && c20.mean > 0 && (c20.t ?? -Infinity) >= 2 && keep[0] && c60 != null && c60.mean != null && c60.mean > 0;
  return { verdict: ok ? "passed" : "did not pass", judgedOn: today, why: `20 sessions mean ${c20.mean}, t ${c20.t}; 60 sessions mean ${c60?.mean ?? null}` };
}
