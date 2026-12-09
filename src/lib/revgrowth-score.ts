// The registered scoring of the revenue-continuation tests (register family revgrowth-2026-12-08, entries a to d;
// research/revgrowth-design.md section 5). Pure: rows in, reports out. scripts/backtest-revgrowth.mjs builds the rows
// from the SEC's Financial Statement Data Sets on the runner and writes what this returns; the unit test runs it on a
// made-up panel with a known answer. Every rule here is the registered one: walk-forward by calendar year with the
// purge on the label's own date, the last eight calendar quarters held out, three baselines fitted on the same training
// rows, statistics per calendar quarter with a Newey-West t, and every bar recomputed on small filers alone.
import { benjaminiHochberg, neweyWestT, pTwoSided } from "./harness.ts";
import {
  BANDS, FEATURES, K, PACES, PACE_MIN_GROWTH, cellKey, chanceOf, fitCells, fitLogit, fitRidge, fitScaler, linear, quantiles3, rangeOf,
  type BaseRate, type Pace, type RevClass, type RevgrowthModel, type Scaler,
} from "./revgrowth.ts";

export type Row = {
  cik: string;
  /** Acceptance time of the decision's filing, "YYYY-MM-DD HH:MM:SS" (or any sortable ISO form, used consistently). */
  t: string;
  cls: RevClass;
  small: boolean;
  /** The registered features; null unless cls is "ok". */
  x: Float64Array | null;
  /** Simple year-on-year growth now, band and pace (for the base-rate table). */
  grow: number | null;
  band: number | null;
  pace: Pace;
  /** Next-quarter outcome and when it became known; null when no later filing reported it in time. */
  grew: 0 | 1 | null;
  z: number | null;
  nextGrowth: number | null;
  keptPace: 0 | 1 | null;
  knownAt: string | null;
  /** True when the next quarter was due long enough ago that its absence is attrition, not "too recent". */
  attrition: boolean;
  /** Four quarters on: higher or not, the clipped log change, and when known. */
  yd: 0 | 1 | null;
  zd: number | null;
  knownAtD: string | null;
};

export type ScoreOpts = { firstYear: number; holdoutClusters: number; minTrain: number; minRows: number; minClusters: number; lag: number; minCell: number; q: number };
export const REGISTERED: ScoreOpts = Object.freeze({ firstYear: 2015, holdoutClusters: 8, minTrain: 2000, minRows: 20_000, minClusters: 16, lag: 4, minCell: 500, q: 0.1 });

export const clusterOf = (t: string): string => `${t.slice(0, 4)}Q${Math.floor((Number(t.slice(5, 7)) - 1) / 3) + 1}`;
const clusterStart = (c: string): string => `${c.slice(0, 4)}-${String((Number(c.slice(5)) - 1) * 3 + 1).padStart(2, "0")}-01`;

export type TT = { mean: number | null; t: number | null; clusters: number };
export type Versus = { baseline: string; early: TT; late: TT; holdout: number | null; aucEarly: TT | null; aucLate: TT | null };
export type Verdict = "passed" | "did not pass" | "too few to tell";
export type GroupReport = {
  rows: number;
  holdoutRows: number;
  /** Mean loss of the candidate on the walk-forward rows (Brier, or mean pinball). */
  loss: number | null;
  auc: number | null;
  versus: Versus[];
  deciles: Array<{ n: number; meanP: number; rate: number }>;
  maxDecileGap: number | null;
  coverage: { pooled: number | null; early: number | null; late: number | null } | null;
  primaryP: number | null;
  /** Every registered bar except the family rule. */
  barsMet: boolean;
  survivesFamily: boolean | null;
  verdict: Verdict;
  why: string;
};
export type EntryReport = { key: "a" | "b" | "c" | "d" | "dRange"; kind: "chance" | "range"; halves: { early: [string, string] | null; late: [string, string] | null; holdout: [string, string] | null }; all: GroupReport; small: GroupReport };

type Target = {
  key: EntryReport["key"];
  kind: "chance" | "range";
  elig: (r: Row) => boolean;
  y: (r: Row) => number | null;
  known: (r: Row) => string | null;
  /** The clipped log change the fade's phi is fitted on. */
  zFade: (r: Row) => number | null;
};

const pinball = (q: number, pred: number, z: number) => (z >= pred ? q * (z - pred) : (1 - q) * (pred - z));
const pin3 = (qs: readonly number[], z: number) => (pinball(0.1, qs[0], z) + pinball(0.5, qs[1], z) + pinball(0.9, qs[2], z)) / 3;

/** Area under the ROC curve by average ranks; null when one class is missing. */
export function auc(ps: ArrayLike<number>, ys: ArrayLike<number>, idx: ArrayLike<number>): number | null {
  const n = idx.length;
  const order = Array.from({ length: n }, (_, r) => r).sort((a, b) => ps[idx[a]] - ps[idx[b]]);
  let pos = 0;
  let rankSum = 0;
  for (let i = 0; i < n; ) {
    let j = i;
    while (j + 1 < n && ps[idx[order[j + 1]]] === ps[idx[order[i]]]) j++;
    const rank = (i + j) / 2 + 1;
    for (let m = i; m <= j; m++) if (ys[idx[order[m]]]) { pos++; rankSum += rank; }
    i = j + 1;
  }
  const neg = n - pos;
  if (!pos || !neg) return null;
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
}

const tt = (xs: number[], lag: number): TT => {
  if (!xs.length) return { mean: null, t: null, clusters: 0 };
  const r = neweyWestT(xs, lag);
  return { mean: r.mean, t: r.t, clusters: xs.length };
};

/** One-feature logistic fit (the fade baseline): returns p(x) for a value of phi x g0. */
function fitOne(xs: Float64Array, y: ArrayLike<number>, idx: ArrayLike<number>): (x: number) => number {
  const s: Scaler = { mean: [0], sd: [1] };
  const w = fitLogit(xs, y, idx, s, 1, 0, 100);
  return (x: number) => chanceOf(w, [x], 0, s, 1);
}

type Walked = {
  target: Target;
  E: number[];
  /** Per row: fold index (-1 not predicted), and whether it is a holdout row. */
  fold: Int16Array;
  hold: Uint8Array;
  y: Float64Array;
  pm: Float64Array;
  lm: Float64Array;
  /** Baselines fitted on all training rows, and on small training rows: losses, and chances for the AUC. */
  lb: Float64Array[];
  pb: Float64Array[];
  lbS: Float64Array[];
  pbS: Float64Array[];
  cover: Uint8Array;
  holdoutFrom: string | null;
};

function walk(rows: readonly Row[], X: Float64Array, target: Target, o: ScoreOpts): Walked {
  const n = rows.length;
  const y = new Float64Array(n).fill(NaN);
  const E: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = rows[i];
    if (r.cls !== "ok" || !r.x || !target.elig(r)) continue;
    const v = target.y(r);
    if (v == null || !Number.isFinite(v) || !target.known(r)) continue;
    y[i] = v;
    E.push(i);
  }
  E.sort((a, b) => (rows[a].t < rows[b].t ? -1 : rows[a].t > rows[b].t ? 1 : 0));
  const mk = () => new Float64Array(n).fill(NaN);
  const out: Walked = { target, E, fold: new Int16Array(n).fill(-1), hold: new Uint8Array(n), y, pm: mk(), lm: mk(), lb: [mk(), mk(), mk()], pb: [mk(), mk(), mk()], lbS: [mk(), mk(), mk()], pbS: [mk(), mk(), mk()], cover: new Uint8Array(n), holdoutFrom: null };
  if (!E.length) return out;
  const clusters = [...new Set(E.map((i) => clusterOf(rows[i].t)))].sort();
  const holdCluster = clusters[Math.max(0, clusters.length - o.holdoutClusters)];
  const H = clusterStart(holdCluster);
  out.holdoutFrom = H;
  const lastYear = Number(H.slice(0, 4));
  const folds: Array<{ start: string; end: string | null; hold: boolean }> = [];
  for (let Y = o.firstYear; Y <= lastYear; Y++) {
    const start = `${Y}-01-01`;
    if (start >= H) break;
    const end = `${Y + 1}-01-01`;
    folds.push({ start, end: end < H ? end : H, hold: false });
  }
  folds.push({ start: H, end: null, hold: true });
  const g0 = new Float64Array(n);
  for (const i of E) g0[i] = X[i * K];
  const zf = new Float64Array(n).fill(NaN);
  for (const i of E) {
    const v = target.zFade(rows[i]);
    if (v != null) zf[i] = v;
  }
  folds.forEach((f, fi) => {
    const train = E.filter((i) => (target.known(rows[i]) as string) < f.start);
    const test = E.filter((i) => rows[i].t >= f.start && (f.end == null || rows[i].t < f.end));
    if (train.length < o.minTrain || !test.length) return;
    const scaler = fitScaler(X, train);
    const phiOf = (idx: number[]) => {
      let a = 0;
      let b = 0;
      for (const i of idx) if (Number.isFinite(zf[i])) { a += g0[i] * zf[i]; b += g0[i] * g0[i]; }
      return b > 0 ? a / b : 1;
    };
    const baselines = (idx: number[]) => {
      const phi = phiOf(idx);
      if (target.kind === "chance") {
        let pos = 0;
        let up = 0;
        let upPos = 0;
        for (const i of idx) { pos += y[i]; if (g0[i] > 0) { up++; upPos += y[i]; } }
        const rate = idx.length ? pos / idx.length : 0.5;
        const rateUp = up ? upPos / up : rate;
        const rateDown = idx.length - up ? (pos - upPos) / (idx.length - up) : rate;
        const faded = new Float64Array(n);
        for (const i of E) faded[i] = phi * g0[i];
        const one = idx.length ? fitOne(faded, y, idx) : () => rate;
        return (i: number): [number, number, number] => [rate, g0[i] > 0 ? rateUp : rateDown, one(phi * g0[i])];
      }
      const q1 = quantiles3(idx.map((i) => y[i]));
      const q2 = quantiles3(idx.map((i) => y[i] - g0[i]));
      const q3 = quantiles3(idx.map((i) => y[i] - phi * g0[i]));
      return (i: number): [number[], number[], number[]] => [q1, q2.map((q) => g0[i] + q), q3.map((q) => phi * g0[i] + q)];
    };
    const trainSmall = train.filter((i) => rows[i].small);
    const bAll = baselines(train);
    const bSmall = trainSmall.length >= Math.min(o.minTrain, 200) ? baselines(trainSmall) : null;
    if (target.kind === "chance") {
      const w = fitLogit(X, y, train, scaler);
      for (const i of test) {
        const p = chanceOf(w, X, i, scaler);
        out.pm[i] = p;
        out.lm[i] = (p - y[i]) ** 2;
        const b = bAll(i) as [number, number, number];
        const bs = bSmall && rows[i].small ? (bSmall(i) as [number, number, number]) : null;
        for (let j = 0; j < 3; j++) {
          out.pb[j][i] = b[j];
          out.lb[j][i] = (b[j] - y[i]) ** 2;
          if (bs) { out.pbS[j][i] = bs[j]; out.lbS[j][i] = (bs[j] - y[i]) ** 2; }
        }
        out.fold[i] = fi;
        out.hold[i] = f.hold ? 1 : 0;
      }
    } else {
      const w = fitRidge(X, y, train, scaler);
      const resid = new Float64Array(n).fill(NaN);
      for (const i of train) resid[i] = y[i] - linear(w, X, i, scaler);
      const cells = fitCells(X, resid, train, K, o.minCell);
      for (const i of test) {
        const pred = linear(w, X, i, scaler);
        const q = rangeOf(pred, cells, X[i * K + FEATURES.indexOf("size")], X[i * K + FEATURES.indexOf("vol")]);
        out.pm[i] = q[1];
        out.lm[i] = pin3(q, y[i]);
        out.cover[i] = y[i] >= q[0] && y[i] <= q[2] ? 1 : 0;
        const b = bAll(i) as [number[], number[], number[]];
        const bs = bSmall && rows[i].small ? (bSmall(i) as [number[], number[], number[]]) : null;
        for (let j = 0; j < 3; j++) {
          out.lb[j][i] = pin3(b[j], y[i]);
          if (bs) out.lbS[j][i] = pin3(bs[j], y[i]);
        }
        out.fold[i] = fi;
        out.hold[i] = f.hold ? 1 : 0;
      }
    }
  });
  return out;
}

const BASELINE_NAMES = ["base rate", "it grew last quarter, so it will again", "latest growth carried forward with a fade"];
const RANGE_BASELINE_NAMES = ["unconditional range", "latest growth carried forward", "latest growth faded"];

function evaluate(rows: readonly Row[], w: Walked, small: boolean, o: ScoreOpts): { report: GroupReport; halves: EntryReport["halves"] } {
  const chance = w.target.kind === "chance";
  const lb = small ? w.lbS : w.lb;
  const pb = small ? w.pbS : w.pb;
  const use = w.E.filter((i) => w.fold[i] >= 0 && (!small || rows[i].small) && Number.isFinite(lb[0][i]));
  const wf = use.filter((i) => !w.hold[i]);
  const ho = use.filter((i) => w.hold[i]);
  const byCluster = new Map<string, number[]>();
  for (const i of wf) {
    const c = clusterOf(rows[i].t);
    (byCluster.get(c) ?? byCluster.set(c, []).get(c)!).push(i);
  }
  const clusters = [...byCluster.keys()].sort();
  const cut = Math.floor(clusters.length / 2);
  const early = clusters.slice(0, cut);
  const late = clusters.slice(cut);
  const span = (cs: string[]): [string, string] | null => (cs.length ? [cs[0], cs[cs.length - 1]] : null);
  const hoClusters = [...new Set(ho.map((i) => clusterOf(rows[i].t)))].sort();
  const meanOf = (arr: Float64Array, idx: number[]) => (idx.length ? idx.reduce((a, i) => a + arr[i], 0) / idx.length : null);
  const gains = (cs: string[], j: number) => cs.map((c) => { const idx = byCluster.get(c)!; return (meanOf(lb[j], idx) as number) - (meanOf(w.lm, idx) as number); });
  const aucGains = (cs: string[], j: number): number[] => {
    const xs: number[] = [];
    for (const c of cs) {
      const idx = byCluster.get(c)!;
      const m = auc(w.pm, w.y, idx);
      if (m == null) continue;
      const b = j === 0 ? 0.5 : auc(pb[j], w.y, idx);
      if (b != null) xs.push(m - b);
    }
    return xs;
  };
  const names = chance ? BASELINE_NAMES : RANGE_BASELINE_NAMES;
  const versus: Versus[] = names.map((baseline, j) => ({
    baseline,
    early: tt(gains(early, j), o.lag),
    late: tt(gains(late, j), o.lag),
    holdout: ho.length ? (meanOf(lb[j], ho) as number) - (meanOf(w.lm, ho) as number) : null,
    aucEarly: chance ? tt(aucGains(early, j), o.lag) : null,
    aucLate: chance ? tt(aucGains(late, j), o.lag) : null,
  }));
  // Deciles of the pooled out-of-sample chances (equal counts).
  const deciles: GroupReport["deciles"] = [];
  let maxGap: number | null = null;
  if (chance && wf.length >= 10) {
    const sorted = [...wf].sort((a, b) => w.pm[a] - w.pm[b]);
    for (let d = 0; d < 10; d++) {
      const part = sorted.slice(Math.floor((d * sorted.length) / 10), Math.floor(((d + 1) * sorted.length) / 10));
      if (!part.length) continue;
      const meanP = meanOf(w.pm, part) as number;
      const rate = meanOf(w.y, part) as number;
      deciles.push({ n: part.length, meanP, rate });
      maxGap = Math.max(maxGap ?? 0, Math.abs(meanP - rate));
    }
  }
  const cov = (idx: number[]) => (idx.length ? idx.reduce((a, i) => a + w.cover[i], 0) / idx.length : null);
  const inHalf = (cs: string[]) => cs.flatMap((c) => byCluster.get(c)!);
  const coverage = chance ? null : { pooled: cov(wf), early: cov(inHalf(early)), late: cov(inHalf(late)) };
  const ts = versus.flatMap((v) => [v.early.t, v.late.t]);
  const ps = ts.map((t) => (t == null ? 1 : t <= 0 ? 1 : (pTwoSided(t) as number)));
  const primaryP = ps.length ? Math.max(...ps) : null;
  const tooFew = wf.length < o.minRows || early.length < o.minClusters || late.length < o.minClusters;
  const fails: string[] = [];
  for (const v of versus) {
    if (!((v.early.t ?? -Infinity) >= 2 && (v.late.t ?? -Infinity) >= 2)) fails.push(`gain over "${v.baseline}" under 2 standard errors in a half`);
    if (chance && !((v.aucEarly?.t ?? -Infinity) >= 2 && (v.aucLate?.t ?? -Infinity) >= 2)) fails.push(`ranking (AUC) gain over "${v.baseline}" under 2 standard errors in a half`);
    if (!((v.holdout ?? -Infinity) > 0)) fails.push(`no gain over "${v.baseline}" in the held-out quarters`);
  }
  if (chance && !(maxGap != null && maxGap <= 0.03)) fails.push("a decile of the chances was more than 3 points from what happened");
  if (coverage) {
    const okPooled = coverage.pooled != null && coverage.pooled >= 0.77 && coverage.pooled <= 0.83;
    const okHalves = [coverage.early, coverage.late].every((c) => c != null && c >= 0.75 && c <= 0.85);
    if (!okPooled || !okHalves) fails.push("the 80% range did not hold close to 80% of outcomes");
  }
  const barsMet = !tooFew && fails.length === 0;
  const report: GroupReport = {
    rows: wf.length,
    holdoutRows: ho.length,
    loss: meanOf(w.lm, wf),
    auc: chance && wf.length ? auc(w.pm, w.y, wf) : null,
    versus, deciles, maxDecileGap: maxGap, coverage, primaryP, barsMet,
    survivesFamily: null,
    verdict: tooFew ? "too few to tell" : "did not pass",
    why: tooFew ? `too few to tell: ${wf.length} scored rows over ${early.length} + ${late.length} quarters` : fails.join("; "),
  };
  return { report, halves: { early: span(early), late: span(late), holdout: span(hoClusters) } };
}

export const TARGETS: Record<EntryReport["key"], Target> = {
  a: { key: "a", kind: "chance", elig: () => true, y: (r) => r.grew, known: (r) => r.knownAt, zFade: (r) => r.z },
  b: { key: "b", kind: "chance", elig: (r) => r.grow != null && r.grow >= PACE_MIN_GROWTH, y: (r) => r.keptPace, known: (r) => r.knownAt, zFade: (r) => r.z },
  c: { key: "c", kind: "range", elig: () => true, y: (r) => r.z, known: (r) => r.knownAt, zFade: (r) => r.z },
  d: { key: "d", kind: "chance", elig: () => true, y: (r) => r.yd, known: (r) => r.knownAtD, zFade: (r) => r.zd },
  dRange: { key: "dRange", kind: "range", elig: () => true, y: (r) => r.zd, known: (r) => r.knownAtD, zFade: (r) => r.zd },
};

export type Scored = {
  entries: Record<EntryReport["key"], EntryReport>;
  /** Entry a re-scored with companies that stopped filing counted as "did not grow" (reported, not a bar). */
  attrition: { rows: number; share: number | null; smallShare: number | null; aAsFailure: GroupReport | null };
  counts: { decisions: number; ok: number; lumpy: number; small: number; companies: number; firstDecision: string | null; lastDecision: string | null };
  baseRates: Record<string, BaseRate>;
  lumpyRate: { all: BaseRate; small: BaseRate };
  model: RevgrowthModel | null;
  /** What the forward record compares against: the small-filer base rate and persistence rates of entry a. */
  forwardBaselines: { baseSmall: number | null; growingSmall: number | null; shrinkingSmall: number | null };
};

function matrixOf(rows: readonly Row[]): Float64Array {
  const X = new Float64Array(rows.length * K);
  rows.forEach((r, i) => { if (r.x) X.set(r.x, i * K); });
  return X;
}

const median = (xs: number[]): number | null => (xs.length ? quantiles3(xs)[1] : null);
function baseRateOf(rs: Row[]): BaseRate {
  const withOut = rs.filter((r) => r.grew != null);
  const pace = withOut.filter((r) => r.keptPace != null);
  const year = rs.filter((r) => r.yd != null);
  const share = (xs: Row[], f: (r: Row) => number) => (xs.length ? xs.reduce((a, r) => a + f(r), 0) / xs.length : null);
  return {
    n: withOut.length,
    grew: share(withOut, (r) => r.grew as number),
    medianNext: median(withOut.map((r) => r.nextGrowth as number).filter(Number.isFinite)),
    keptPace: share(pace, (r) => r.keptPace as number),
    higherYearOn: share(year, (r) => r.yd as number),
  };
}

/** Scores entries a to d on the rows and fits the model the cards read. `scoredAt` stamps the model's version. */
export function scorePanel(rows: readonly Row[], scoredAt: string, o: ScoreOpts = REGISTERED): Scored {
  const X = matrixOf(rows);
  const entries = {} as Scored["entries"];
  const walked = {} as Record<EntryReport["key"], Walked>;
  for (const key of ["a", "b", "c", "d", "dRange"] as const) {
    const w = walk(rows, X, TARGETS[key], o);
    walked[key] = w;
    const all = evaluate(rows, w, false, o);
    const small = evaluate(rows, w, true, o);
    entries[key] = { key, kind: TARGETS[key].kind, halves: all.halves, all: all.report, small: small.report };
  }
  // The family rule: Benjamini-Hochberg across the four registered entries, for all filers and for small filers.
  const family = ["a", "b", "c", "d"] as const;
  for (const g of ["all", "small"] as const) {
    const bh = benjaminiHochberg(family.map((k) => entries[k][g].primaryP), o.q);
    family.forEach((k, j) => {
      const r = entries[k][g];
      if (r.verdict === "too few to tell") return;
      r.survivesFamily = bh.survives[j];
      if (r.barsMet && bh.survives[j]) { r.verdict = "passed"; r.why = "every registered bar met"; }
      else if (r.barsMet) r.why = "met its own bars but not the family rule (Benjamini-Hochberg q = 0.10)";
    });
    // d's range is judged by entry c's rule on its own, outside the family of four.
    const dr = entries.dRange[g];
    if (dr.verdict !== "too few to tell" && dr.barsMet) { dr.verdict = "passed"; dr.why = "every registered bar met"; }
  }
  // Attrition: entry a with "no later filing" counted as did-not-grow, known 300 days after the decision.
  const ok = rows.filter((r) => r.cls === "ok" && r.x);
  const lost = ok.filter((r) => r.attrition && r.grew == null);
  const withEither = ok.filter((r) => r.grew != null || r.attrition);
  let aAsFailure: GroupReport | null = null;
  if (lost.length) {
    const plus300 = (t: string) => new Date(Date.parse(`${t.slice(0, 10)}T00:00:00Z`) + 300 * 86_400_000).toISOString().slice(0, 10);
    const alt: Target = { ...TARGETS.a, y: (r) => (r.grew != null ? r.grew : r.attrition ? 0 : null), known: (r) => r.knownAt ?? (r.attrition ? plus300(r.t) : null), zFade: (r) => r.z };
    aAsFailure = evaluate(rows, walk(rows, X, alt, o), false, o).report;
    aAsFailure.verdict = aAsFailure.verdict === "too few to tell" ? "too few to tell" : aAsFailure.barsMet ? "passed" : "did not pass";
  }
  const smallEither = withEither.filter((r) => r.small);
  // The base-rate table: descriptive, over every labelled row.
  const baseRates: Record<string, BaseRate> = {};
  for (let b = 0; b < BANDS.length; b++) for (const p of PACES) for (const s of [false, true]) {
    baseRates[cellKey(b, p, s)] = baseRateOf(ok.filter((r) => r.band === b && r.pace === p && (!s || r.small)));
  }
  const odd = rows.filter((r) => r.cls === "lumpy" || r.cls === "tiny-base" || r.cls === "jump");
  // The model the cards read: the registered fits on every labelled row.
  let model: RevgrowthModel | null = null;
  const idxOf = (t: Target) => walked[t.key].E;
  const ia = idxOf(TARGETS.a);
  if (ia.length >= o.minTrain) {
    const scaler = fitScaler(X, ia);
    const fitChance = (t: Target) => { const idx = idxOf(t); return idx.length >= o.minTrain ? fitLogit(X, walked[t.key].y, idx, scaler) : null; };
    const fitRange = (t: Target) => {
      const idx = idxOf(t);
      if (idx.length < o.minTrain) return null;
      const y = walked[t.key].y;
      const w = fitRidge(X, y, idx, scaler);
      const resid = new Float64Array(rows.length).fill(NaN);
      for (const i of idx) resid[i] = y[i] - linear(w, X, i, scaler);
      return { w, cells: fitCells(X, resid, idx, K, o.minCell) };
    };
    model = { version: scoredAt.slice(0, 10), features: [...FEATURES], scaler, a: fitChance(TARGETS.a) as number[], b: fitChance(TARGETS.b), d: fitChance(TARGETS.d), c: fitRange(TARGETS.c), dRange: fitRange(TARGETS.dRange) };
  }
  const smallA = ok.filter((r) => r.small && r.grew != null);
  const rate = (xs: Row[]) => (xs.length ? xs.reduce((a, r) => a + (r.grew as number), 0) / xs.length : null);
  const ts = rows.map((r) => r.t).sort();
  return {
    entries,
    attrition: { rows: lost.length, share: withEither.length ? lost.length / withEither.length : null, smallShare: smallEither.length ? smallEither.filter((r) => r.grew == null).length / smallEither.length : null, aAsFailure },
    counts: { decisions: rows.length, ok: ok.length, lumpy: odd.length, small: rows.filter((r) => r.small).length, companies: new Set(rows.map((r) => r.cik)).size, firstDecision: ts[0] ?? null, lastDecision: ts[ts.length - 1] ?? null },
    baseRates,
    lumpyRate: { all: baseRateOf(odd), small: baseRateOf(odd.filter((r) => r.small)) },
    model,
    forwardBaselines: { baseSmall: rate(smallA), growingSmall: rate(smallA.filter((r) => (r.grow ?? 0) > 0)), shrinkingSmall: rate(smallA.filter((r) => (r.grow ?? 0) <= 0)) },
  };
}

// ------------------------------------------------------------------ the results file (src/lib/revgrowth-results.ts)

export const REVGROWTH_IDS = {
  a: "2026-12-08-revgrowth-a-keeps-growing-history",
  b: "2026-12-08-revgrowth-b-keeps-pace-history",
  c: "2026-12-08-revgrowth-c-next-quarter-range-history",
  d: "2026-12-08-revgrowth-d-year-ahead-history",
  extras: "2026-12-08-revgrowth-extras-history",
  forward: "2026-12-08-revgrowth-forward",
} as const;

/** What the ledger and the cards read per registered entry. */
export type EntryLine = { registerId: string; status: "not run" | "scored"; verdict: Verdict | null; smallVerdict: Verdict | null; headline: string };

export type RevgrowthResults = {
  family: "revgrowth-2026-12-08";
  status: "not run" | "scored";
  scoredAt: string | null;
  headline: string;
  coverage: null | {
    files: string[];
    missingFiles: string[];
    companies: number;
    /** Companies whose last quarterly or annual report is more than a year before the newest file: stopped filing. */
    stoppedFiling: number;
    decisions: number;
    ok: number;
    lumpy: number;
    small: number;
    firstDecision: string | null;
    lastDecision: string | null;
  };
  scored: Scored | null;
};

const pct = (x: number | null | undefined, d = 0) => (x == null || !Number.isFinite(x) ? "–" : `${(x * 100).toFixed(d)}%`);
const NAMES: Record<"a" | "b" | "c" | "d", string> = { a: "Whether a company's revenue keeps growing next quarter", b: "Whether a growing company keeps at least half its pace", c: "Next quarter's growth with an 80% range", d: "Whether revenue is higher a year on" };

/** One plain sentence per entry: rows, the model against the base rate, and both verdicts. */
export function entryLine(key: "a" | "b" | "c" | "d", s: Scored | null): EntryLine {
  const registerId = REVGROWTH_IDS[key];
  if (!s) return { registerId, status: "not run", verdict: null, smallVerdict: null, headline: "Written down in advance; not yet run. It reads SEC filings on the deployed server, one quarterly file at a time, and is scored once when every file is read." };
  const e = s.entries[key];
  const part = (g: GroupReport, who: string) => `${who}: ${g.rows.toLocaleString("en-US")} scored company-quarters, ${g.verdict}${g.verdict === "passed" ? "" : ` (${g.why})`}`;
  const extra = e.kind === "chance" && e.all.auc != null ? ` Ranking skill (AUC) ${e.all.auc.toFixed(2)}; largest decile miss ${pct(e.all.maxDecileGap, 1)}.` : e.all.coverage ? ` The 80% range held ${pct(e.all.coverage.pooled, 0)} of outcomes.` : "";
  return { registerId, status: "scored", verdict: e.all.verdict, smallVerdict: e.small.verdict, headline: `${NAMES[key]}. ${part(e.all, "All filers")}. ${part(e.small, "Small filers")}.${extra}` };
}
