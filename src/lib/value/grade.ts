// The forward test of the Undervalued list, pure part (register 2026-12-14-value1-value-score-forward). Every rule here
// is the register's, word for word where it can be: labels, costs, cells, the placebo and the judging. The server part
// (grade.server.ts) reads the stored closes and writes each cohort's result once.
import { holm, neweyWestT } from "../harness.ts";
import type { MonthRecord, RecordName } from "./view.ts";
import { classSafeShares, marketValue, splitMultiple, type Split } from "./score.ts";
import type { Fundamentals } from "../outside/sec-facts.ts";

export const GRADE_RULE = Object.freeze({
  horizon: 63,
  cost: 0.004,
  costUnder5: 0.01,
  nwLag: 2,
  judgeOn: "2028-06-30",
  judgeAtCohorts: 18,
  minCohorts: 12,
  minNames: 300,
  minNamesC: 100,
  minPerSideC: 5,
  tPass: 2.0,
  placeboVoid: 3.0,
  placeboSeed: 20261215,
  alpha: 0.05,
});

/** FNV-1a (32-bit) of "symbol|session" with the register's seed folded into the offset basis. */
export function placeboHash(symbol: string, session: string): number {
  let h = (0x811c9dc5 ^ GRADE_RULE.placeboSeed) >>> 0;
  const s = `${symbol}|${session}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** A cell's mean label after costs, its mean before costs (register mustAlsoReport), labelled names and unlabelled names. */
export type CellResult = { mean: number | null; gross?: number | null; n: number; unlabelled: number };
export type CohortResult = {
  month: string;
  day: string;
  horizonDay: string;
  a: CellResult;
  b: CellResult;
  /** Trap-risk names' mean CELL A label minus quality-passes names', among the cheapest fifth by V; null under 5 a side. */
  c: { diff: number | null; trap: number; passes: number };
  placebo: CellResult;
  /**
   * The December 2026 cohort only (register 2026-12-20-value1-value-score-forward-december-marks): the same cohort
   * graded with its names formed on a wrong share count dropped. Described, never judged.
   */
  withoutWrongCount?: (Omit<CohortResult, "withoutWrongCount"> & { dropped: number }) | null;
};

type Px = (symbol: string, day: string) => number | null;
const avg = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

/** One cohort's labels and cell means, from the formation and horizon closes. */
export function gradeCohort(rec: MonthRecord, close: Px, bench: Px): CohortResult {
  const D = rec.day;
  const H = rec.horizonDay;
  const spyR = (() => {
    const a = bench("SPY", D), b = bench("SPY", H);
    return a && b ? b / a - 1 : null;
  })();
  const ret = new Map<string, number>();
  for (const [s] of rec.names) {
    const a = close(s, D), b = close(s, H);
    if (a && b && a > 0 && b > 0) ret.set(s, b / a - 1);
  }
  const cost = (formation: number) => (formation < 5 ? GRADE_RULE.costUnder5 : GRADE_RULE.cost);
  const byName = new Map(rec.names.map((x) => [x[0], x]));
  const labelA = (s: string): number | null => {
    const r = ret.get(s);
    const x = byName.get(s);
    return r == null || spyR == null || !x ? null : r - spyR - cost(x[4]);
  };
  const labelB = (s: string): number | null => {
    const r = ret.get(s);
    const x = byName.get(s);
    if (r == null || !x || !x[5]) return null;
    const a = bench(x[5], D), b = bench(x[5], H);
    return a && b ? r - (b / a - 1) - cost(x[4]) : null;
  };
  const cell = (names: readonly string[], f: (s: string) => number | null): CellResult => {
    const xs = names.map(f).filter((v): v is number => v != null && Number.isFinite(v));
    // Before costs: the same names with their cost added back.
    const gs = names.map((s) => { const v = f(s); const x = byName.get(s); return v != null && Number.isFinite(v) && x ? v + cost(x[4]) : null; }).filter((v): v is number => v != null);
    return { mean: avg(xs), gross: avg(gs), n: xs.length, unlabelled: names.length - xs.length };
  };
  const a = cell(rec.top, labelA);
  const b = cell(rec.top, labelB);
  const tier = new Map(rec.names.map((x) => [x[0], x[1]]));
  const trapL = rec.cheapestByValuation.filter((s) => tier.get(s) === "trap").map(labelA).filter((v): v is number => v != null);
  const passL = rec.cheapestByValuation.filter((s) => tier.get(s) === "passes").map(labelA).filter((v): v is number => v != null);
  const c = { diff: trapL.length >= GRADE_RULE.minPerSideC && passL.length >= GRADE_RULE.minPerSideC ? avg(trapL)! - avg(passL)! : null, trap: trapL.length, passes: passL.length };
  const k = rec.top.length;
  const placeboNames = rec.names.map((x) => x[0]).sort((p, q) => placeboHash(p, D) - placeboHash(q, D) || (p < q ? -1 : 1)).slice(0, k);
  return { month: rec.month, day: D, horizonDay: H, a, b, c, placebo: cell(placeboNames, labelA) };
}

// ------------------------------------------------------------------------------------------------ Student t

function logGamma(x: number): number {
  const g = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let y = x;
  const tmp = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
  let ser = 1.000000000190015;
  for (const c of g) ser += c / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}
function betaCf(a: number, b: number, x: number): number {
  const EPS = 3e-14, FPMIN = 1e-300;
  let c = 1, d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d; if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c; if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}
/** The regularized incomplete beta I_x(a, b). */
export function incBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * betaCf(a, b, x)) / a : 1 - (bt * betaCf(b, a, 1 - x)) / b;
}
/** One-sided p: the chance a Student t with `df` degrees of freedom is at least `t` (upper tail). */
export function tUpper(t: number, df: number): number {
  const x = df / (df + t * t);
  const tail = 0.5 * incBeta(x, df / 2, 0.5);
  return t >= 0 ? tail : 1 - tail;
}

// ------------------------------------------------------------------------------------------------ judging

export type CellVerdict = "passed" | "did not pass" | "too few to tell" | "void";
export type CellJudged = { cell: "A" | "B" | "C"; cohorts: number; names: number; mean: number | null; t: number | null; p: number | null; holmP: number | null; verdict: CellVerdict };
export type Judgement = {
  due: boolean;
  why: string;
  cohorts: number;
  cells: CellJudged[];
  placebo: { mean: number | null; t: number | null; voids: boolean };
  /** One line for the page. */
  headline: string;
};

/** Whether the test is due (the judging day reached, or 18 cohorts closed) and, if so, each cell's verdict. */
export function judge(cohorts: readonly CohortResult[], today: string): Judgement {
  const n = cohorts.length;
  const due = today >= GRADE_RULE.judgeOn || n >= GRADE_RULE.judgeAtCohorts;
  const series = (f: (c: CohortResult) => number | null) => cohorts.map(f).filter((v): v is number => v != null && Number.isFinite(v));
  const stat = (xs: number[]) => {
    if (xs.length < 3) return { mean: xs.length ? avg(xs) : null, t: null };
    const r = neweyWestT(xs, GRADE_RULE.nwLag);
    return { mean: r.mean, t: r.t };
  };
  const pl = stat(series((c) => c.placebo.mean));
  const voids = pl.t != null && Math.abs(pl.t) >= GRADE_RULE.placeboVoid;
  const cell = (k: "A" | "B" | "C"): CellJudged => {
    const xs = series((c) => (k === "A" ? c.a.mean : k === "B" ? c.b.mean : c.c.diff));
    const names = cohorts.reduce((s, c) => s + (k === "A" ? c.a.n : k === "B" ? c.b.n : Math.min(c.c.trap, c.c.passes)), 0);
    const { mean, t } = stat(xs);
    // C is one-sided the other way: the trap names should trail.
    const p = t == null ? null : tUpper(k === "C" ? -t : t, Math.max(1, xs.length - 1));
    const few = xs.length < GRADE_RULE.minCohorts || names < (k === "C" ? GRADE_RULE.minNamesC : GRADE_RULE.minNames);
    return { cell: k, cohorts: xs.length, names, mean, t, p, holmP: null, verdict: few ? "too few to tell" : "did not pass" };
  };
  const cells = [cell("A"), cell("B"), cell("C")];
  const adj = holm(cells.map((c) => c.p));
  cells.forEach((c, i) => {
    c.holmP = c.p == null ? null : adj[i];
    if (c.verdict === "too few to tell") return;
    if (voids && c.cell !== "C") { c.verdict = "void"; return; }
    const signOk = c.cell === "C" ? c.mean != null && c.mean < 0 && c.t != null && c.t <= -GRADE_RULE.tPass : c.mean != null && c.mean > 0 && c.t != null && c.t >= GRADE_RULE.tPass;
    c.verdict = signOk && c.holmP != null && c.holmP <= GRADE_RULE.alpha ? "passed" : "did not pass";
  });
  const [A, B] = cells;
  const headline = !due
    ? `Not tested yet: ${n} of ${GRADE_RULE.judgeAtCohorts} monthly lists graded; judged on ${GRADE_RULE.judgeOn} or at ${GRADE_RULE.judgeAtCohorts}.`
    : A.verdict === "passed" && B.verdict !== "passed"
      ? `Tested: beat SPY, not its sector (${A.cohorts} cohorts).`
      : A.verdict === "passed" && B.verdict === "passed"
        ? `Tested: the top fifth beat SPY and its sector funds after costs (${A.cohorts} cohorts).`
        : A.verdict === "void"
          ? "Tested: void (the random placebo moved too much)."
          : A.verdict === "too few to tell"
            ? `Tested: too few to tell (${A.cohorts} cohorts, ${A.names} names).`
            : `Tested: no edge (${A.cohorts} cohorts).`;
  return { due, why: due ? (today >= GRADE_RULE.judgeOn ? "the judging day is reached" : `${n} cohorts have closed`) : "not due", cohorts: n, cells, placebo: { mean: pl.mean, t: pl.t, voids }, headline };
}


// ------------------------------------------------------------------------------------------------ December 2026 marks

/**
 * Register 2026-12-20-value1-value-score-forward-december-marks (an amendment that adds only to what the test reports):
 * the December 2026 cohort was formed before tabs13's share-count fix (classSafeShares). Every result is also described
 * without it, and with its names formed on a wrong share count dropped. Described, never judged.
 */
export const MARKS = Object.freeze({ registerId: "2026-12-20-value1-value-score-forward-december-marks", month: "2026-12", gap: 0.1 });

export type CountMark =
  | { s: string; mark: "wrong" | "right"; formationValue: number | null; safeValue: number | null; gap: number | null; basis: "copy as at formation" | "copy re-read since formation"; why: string }
  | { s: string; mark: "unknown"; why: string };

/**
 * One December name's mark, by the amendment's rule. FORMATION VALUE: the record's close x the copy's newest filed count
 * through the splits after its date (the rule before the fix). CLASS-SAFE VALUE: the same close x the count
 * classSafeShares gives on the copy limited to periods ending on or before the formation day. WRONG when they differ by
 * more than 10%, or when classSafeShares gives no count; UNKNOWN when there is no copy, no count, or a count dated after
 * the formation day. Pure.
 */
export function markCount(name: RecordName, day: string, copy: { fund: Pick<Fundamentals, "shares" | "quarters" | "years"> | null; readAt: string | null } | null, splits: readonly Split[], formedAt: string): CountMark {
  const [s, , , , close] = name;
  const f = copy?.fund;
  if (!f) return { s, mark: "unknown", why: "no kept SEC copy" };
  const sh = f.shares;
  if (!sh || !(sh.value > 0) || typeof sh.asOf !== "string") return { s, mark: "unknown", why: "no share count on file" };
  if (sh.asOf > day) return { s, mark: "unknown", why: `the copy's newest count is dated ${sh.asOf}, after the formation day` };
  const basis = copy.readAt && copy.readAt > formedAt ? "copy re-read since formation" as const : "copy as at formation" as const;
  const formationValue = marketValue(close, sh.value, sh.asOf, splits, day);
  const at = { shares: sh, quarters: (f.quarters ?? []).filter((p) => p && p.end <= day), years: (f.years ?? []).filter((p) => p && p.end <= day) };
  const safe = classSafeShares(at, splits);
  if (!safe) return { s, mark: "unknown", why: "no share count on file" };
  if (safe.value == null) return { s, mark: "wrong", formationValue, safeValue: null, gap: null, basis, why: `no count the fixed list trusts: ${safe.why}` };
  const safeValue = close > 0 ? close * safe.value * splitMultiple(splits, safe.asOf, day) : null;
  if (formationValue == null || safeValue == null || !(safeValue > 0)) return { s, mark: "unknown", why: "no formation close" };
  const gap = formationValue / safeValue - 1;
  return Math.abs(gap) > MARKS.gap
    ? { s, mark: "wrong", formationValue, safeValue, gap, basis, why: `valued on ${Math.round(sh.value).toLocaleString("en-US")} shares (${sh.basis}, ${sh.asOf}); the fixed count is ${Math.round(safe.value).toLocaleString("en-US")} (${safe.basis}, ${safe.asOf})` }
    : { s, mark: "right", formationValue, safeValue, gap, basis, why: "within 10%" };
}

/** The record with these names dropped from its lists (nothing re-ranked; n is the names left). */
export function dropNames(rec: MonthRecord, drop: ReadonlySet<string>): MonthRecord {
  const names = rec.names.filter((x) => !drop.has(x[0]));
  return { ...rec, n: names.length, names, top: rec.top.filter((s) => !drop.has(s)), cheapestByValuation: rec.cheapestByValuation.filter((s) => !drop.has(s)) };
}

export type CellDescribed = { cohorts: number; names: number; mean: number | null; gross: number | null; t: number | null };
export type Described = { cohorts: number; months: string[]; a: CellDescribed; b: CellDescribed; c: CellDescribed; placebo: CellDescribed };

/** Each cell's figures over these cohorts, with no verdict (the amendment's reads are described, never judged). */
export function describe(cohorts: readonly CohortResult[]): Described {
  const one = (pick: (c: CohortResult) => { m: number | null; g: number | null; n: number }): CellDescribed => {
    const rows = cohorts.map(pick);
    const xs = rows.map((r) => r.m).filter((v): v is number => v != null && Number.isFinite(v));
    const gs = rows.map((r) => r.g).filter((v): v is number => v != null && Number.isFinite(v));
    const t = xs.length >= 3 ? neweyWestT(xs, GRADE_RULE.nwLag).t : null;
    return { cohorts: xs.length, names: rows.reduce((s, r) => s + r.n, 0), mean: avg(xs), gross: avg(gs), t: t != null && Number.isFinite(t) ? t : null };
  };
  return {
    cohorts: cohorts.length,
    months: cohorts.map((c) => c.month),
    a: one((c) => ({ m: c.a.mean, g: c.a.gross ?? null, n: c.a.n })),
    b: one((c) => ({ m: c.b.mean, g: c.b.gross ?? null, n: c.b.n })),
    c: one((c) => ({ m: c.c.diff, g: c.c.diff, n: Math.min(c.c.trap, c.c.passes) })),
    placebo: one((c) => ({ m: c.placebo.mean, g: c.placebo.gross ?? null, n: c.placebo.n })),
  };
}

export type MarksSummary = { month: string; taken: boolean; wrong: number; right: number; unknown: number; reRead: number; wrongNames: string[] };
/**
 * The amendment's three extra reads: (a) every result with and without the December 2026 cohort, (b) its names formed
 * on a wrong share count, (c) the cells with those names dropped from it. Null parts when the cohort is not graded yet.
 */
export function decemberReads(cohorts: readonly CohortResult[], marks: MarksSummary | null): { registerId: string; withDecember: Described; withoutDecember: Described; wrongDropped: Described | null; marks: MarksSummary | null } {
  const isDec = (c: CohortResult) => c.month === MARKS.month;
  const dec = cohorts.find(isDec);
  return {
    registerId: MARKS.registerId,
    withDecember: describe(cohorts),
    withoutDecember: describe(cohorts.filter((c) => !isDec(c))),
    wrongDropped: dec?.withoutWrongCount ? describe(cohorts.map((c) => (isDec(c) && c.withoutWrongCount ? c.withoutWrongCount : c))) : null,
    marks,
  };
}
