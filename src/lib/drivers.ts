// "What's pushing this stock": the owner's twelve driver engines (2026-12-06), the features the history test
// (research/register.json 2026-12-07-drivers-ensemble-history) can rebuild, the independence clusters, and the honest
// Outlook rule. Pure: no network, no database. Shared by scripts/backtest-drivers.mjs (history), the collector's forward
// record (2026-12-07-drivers-ensemble-forward) and the panels (src/components/drivers-panel.tsx).
//
// Every number shown carries its source and date; a missing number is "–"; anything not passed on the register is
// "Untested — shown as context, not used in any score." No buy or sell, no sizing, no orders.
import { meanSd } from "./explosive-rules.ts";
import { above20At, percentileRanks, rvol2Within5, up5At } from "./squeeze.ts";

export const HISTORY_ID = "2026-12-07-drivers-ensemble-history";
export const FORWARD_ID = "2026-12-07-drivers-ensemble-forward";
export const VERSION = "drivers-v1";
export const UNTESTED = "Untested — shown as context, not used in any score.";
export const NO_EDGE_WORDS = "No tested edge";
export const NOT_ADVICE = "Not advice: no buy or sell, no sizing, no orders.";
export const dash = "–";

export const HORIZONS = [1, 5, 10, 30] as const;
export type Horizon = (typeof HORIZONS)[number];
export const SEED = 20261207;
export const MIN_MONTHS = 24;
export const SLOPE_RANGE: readonly [number, number] = [0.8, 1.25];
/** |mean Spearman rho| at or above this joins two readings into one "same underlying event" cluster. */
export const CLUSTER_RHO = 0.5;

// ------------------------------------------------------------------ engines

export type EngineId =
  | "fundamentals"
  | "institutional"
  | "squeeze"
  | "options"
  | "technical"
  | "macro"
  | "sector"
  | "news"
  | "corporate"
  | "microstructure"
  | "catalysts"
  | "regime";

export const ENGINES: ReadonlyArray<{ id: EngineId; name: string; feeds: string; coin: boolean }> = [
  { id: "fundamentals", name: "Fundamentals", feeds: "company-fundamentals.server.ts, financials-fresh.ts, cash-pile.ts, earnings-beat.ts (Nasdaq)", coin: false },
  { id: "institutional", name: "Institutional flow", feeds: "analyst-insider.server.ts (api.nasdaq.com: institutional holdings, insider trades, analyst ratings and targets)", coin: false },
  { id: "squeeze", name: "Short squeeze", feeds: "squeeze.server.ts, short-interest.server.ts (FINRA), explosive-board.ts (Reg SHO)", coin: false },
  { id: "options", name: "Options & gamma", feeds: "options-lean.server.ts, options-flow.server.ts (OCC volumes, Nasdaq chains)", coin: true },
  { id: "technical", name: "Technical", feeds: "explosive-board.ts barRead / cheap-context.ts (Yahoo daily chart)", coin: true },
  { id: "macro", name: "Macro", feeds: "macro.ts, catalysts.ts (FOMC, CPI, jobs dates), rates-extra.server.ts", coin: true },
  { id: "sector", name: "Sector", feeds: "live-now.server.ts sector funds (Yahoo), cheap-universe-data.ts sector", coin: false },
  { id: "news", name: "News & sentiment", feeds: "sentiment.server.ts, news-board.server.ts (Yahoo RSS headlines)", coin: true },
  { id: "corporate", name: "Corporate events", feeds: "growth-any.server.ts share counts (Nasdaq), halts.server.ts, catalysts.ts", coin: false },
  { id: "microstructure", name: "Microstructure & supply", feeds: "explosive-board.ts (volume, dollar volume); order book and aggressive volume are paid data only", coin: true },
  { id: "catalysts", name: "Catalysts", feeds: "catalysts.server.ts (Nasdaq earnings calendar, macro calendar, options expiry)", coin: true },
  { id: "regime", name: "Risk & regime", feeds: "macro-snapshot.ts / market regime readings (SPY trend and volatility)", coin: true },
];

// ------------------------------------------------------------------ features (registered; never change, a change is a new entry)

export type FeatureId =
  | "ret1"
  | "ret5"
  | "ret20"
  | "fromHigh"
  | "above20"
  | "up5"
  | "vol20"
  | "spyRet20"
  | "spyAbove200"
  | "rvol"
  | "rvol2in5"
  | "logDollarVol"
  | "dtcRank"
  | "siRising"
  | "siMissing"
  | "callShareRank"
  | "optionsMissing"
  | "earnings10"
  | "justReported"
  | "sectorRel20"
  | "stockVsSector20";

export const FEATURES: ReadonlyArray<{ id: FeatureId; engine: EngineId; label: string; dateLevel: boolean }> = [
  { id: "ret1", engine: "technical", label: "1-session change", dateLevel: false },
  { id: "ret5", engine: "technical", label: "5-session change", dateLevel: false },
  { id: "ret20", engine: "technical", label: "20-session change (momentum)", dateLevel: false },
  { id: "fromHigh", engine: "technical", label: "Distance from the 52-week high", dateLevel: false },
  { id: "above20", engine: "technical", label: "Close above its 20-session average", dateLevel: false },
  { id: "up5", engine: "technical", label: "Up 10% or more in 5 sessions", dateLevel: false },
  { id: "vol20", engine: "regime", label: "20-session volatility", dateLevel: false },
  { id: "spyRet20", engine: "regime", label: "Market (SPY) 20-session change", dateLevel: true },
  { id: "spyAbove200", engine: "regime", label: "Market (SPY) above its 200-session average", dateLevel: true },
  { id: "rvol", engine: "microstructure", label: "Relative volume (vs 50 sessions)", dateLevel: false },
  { id: "rvol2in5", engine: "microstructure", label: "Volume 2x normal within 5 sessions", dateLevel: false },
  { id: "logDollarVol", engine: "microstructure", label: "Dollar volume (liquidity)", dateLevel: false },
  { id: "dtcRank", engine: "squeeze", label: "Days to cover rank", dateLevel: false },
  { id: "siRising", engine: "squeeze", label: "Short interest rising", dateLevel: false },
  { id: "siMissing", engine: "squeeze", label: "No FINRA short interest row", dateLevel: false },
  { id: "callShareRank", engine: "options", label: "Options call share rank", dateLevel: false },
  { id: "optionsMissing", engine: "options", label: "No options volume record", dateLevel: false },
  { id: "earnings10", engine: "catalysts", label: "Earnings within 10 sessions", dateLevel: false },
  { id: "justReported", engine: "catalysts", label: "Reported earnings in the last 5 sessions", dateLevel: false },
  { id: "sectorRel20", engine: "sector", label: "Sector fund vs SPY, 20 sessions", dateLevel: false },
  { id: "stockVsSector20", engine: "sector", label: "Stock vs its sector fund, 20 sessions", dateLevel: false },
];
export const FEATURE_IDS: readonly FeatureId[] = FEATURES.map((f) => f.id);
export const FEATURE_INDEX: Readonly<Record<FeatureId, number>> = Object.fromEntries(FEATURE_IDS.map((id, i) => [id, i])) as Record<FeatureId, number>;

/** Nasdaq sector words (cheap-universe-data.ts) to the SPDR sector fund. */
export const SECTOR_FUND: Readonly<Record<string, string>> = {
  Technology: "XLK",
  "Health Care": "XLV",
  Finance: "XLF",
  Energy: "XLE",
  Industrials: "XLI",
  "Consumer Discretionary": "XLY",
  "Consumer Staples": "XLP",
  Utilities: "XLU",
  "Real Estate": "XLRE",
  Telecommunications: "XLC",
  "Basic Materials": "XLB",
};

export type Bars = { close: readonly number[]; high: readonly number[]; volume: readonly number[] | null };
export type FeatureRow = Record<FeatureId, number | null>;

const finiteOr = (x: number) => (Number.isFinite(x) ? x : null);
const b01 = (x: boolean | null) => (x == null ? null : x ? 1 : 0);

export function retN(close: readonly number[], t: number, n: number): number | null {
  if (t - n < 0 || t >= close.length || !(close[t - n] > 0) || !(close[t] > 0)) return null;
  return close[t] / close[t - n] - 1;
}

/** The bar-only features of one stock at bar t (registered definitions). Missing values are null. */
export function barFeatures(b: Bars, t: number): Pick<FeatureRow, "ret1" | "ret5" | "ret20" | "fromHigh" | "above20" | "up5" | "vol20" | "rvol" | "rvol2in5" | "logDollarVol"> {
  const c = b.close;
  let fromHigh: number | null = null;
  if (t >= 251) {
    let hi = -Infinity;
    for (let k = t - 251; k <= t; k++) if (b.high[k] > hi) hi = b.high[k];
    fromHigh = hi > 0 ? c[t] / hi - 1 : null;
  }
  const r: number[] = [];
  for (let k = Math.max(1, t - 19); k <= t; k++) r.push(c[k - 1] > 0 && c[k] > 0 ? c[k] / c[k - 1] - 1 : Number.NaN);
  const ms = t >= 20 ? meanSd(r, 0, r.length - 1, 20) : null;
  let rvol: number | null = null;
  let ldv: number | null = null;
  const v = b.volume;
  if (v && t >= 50) {
    let s = 0;
    for (let k = t - 50; k < t; k++) s += v[k];
    rvol = s > 0 ? v[t] / (s / 50) : null;
  }
  if (v && t >= 19) {
    let s = 0;
    for (let k = t - 19; k <= t; k++) s += c[k] * v[k];
    ldv = s > 0 ? Math.log(s / 20) : null;
  }
  return {
    ret1: retN(c, t, 1),
    ret5: retN(c, t, 5),
    ret20: retN(c, t, 20),
    fromHigh,
    above20: b01(above20At(c, t)),
    up5: b01(up5At(c, t)),
    vol20: ms ? finiteOr(ms.sd) : null,
    rvol,
    rvol2in5: b01(rvol2Within5(v, t)),
    logDollarVol: ldv,
  };
}

/** Short-interest features from the date's days-to-cover ranks: rank 0.5 and siRising 0 when the stock has no row. */
export function siFeatures(rank: number | null, rising: boolean | null): Pick<FeatureRow, "dtcRank" | "siRising" | "siMissing"> {
  if (rank == null) return { dtcRank: 0.5, siRising: 0, siMissing: 1 };
  return { dtcRank: rank, siRising: rising ? 1 : 0, siMissing: 0 };
}

export function optionsFeatures(rank: number | null): Pick<FeatureRow, "callShareRank" | "optionsMissing"> {
  return rank == null ? { callShareRank: 0.5, optionsMissing: 1 } : { callShareRank: rank, optionsMissing: 0 };
}

/** Percentile ranks keyed like the input (re-exported for the script and the live record). */
export function ranksOf(values: ReadonlyArray<number | null>): Array<number | null> {
  return percentileRanks(values);
}
export const percentileRanksOf = ranksOf;

// ------------------------------------------------------------------ model application (frozen fits)

export type FrozenFit = {
  /** Intercept then one coefficient per feature in FEATURE_IDS order, on standardised features. */
  beta: number[];
  mean: number[];
  sd: number[];
  month: string;
  n: number;
};

export const sigmoid = (z: number) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));

/** The linear score of a frozen fit; a missing feature takes the training mean (z = 0). Also returns which were filled. */
export function scoreWith(fit: FrozenFit, cols: readonly FeatureId[], row: Partial<FeatureRow>): { eta: number; filled: FeatureId[] } {
  let eta = fit.beta[0];
  const filled: FeatureId[] = [];
  cols.forEach((id, j) => {
    const x = row[id];
    if (x == null || !Number.isFinite(x)) {
      filled.push(id);
      return;
    }
    eta += (fit.beta[j + 1] * (x - fit.mean[j])) / (fit.sd[j] || 1);
  });
  return { eta, filled };
}

export const chanceWith = (fit: FrozenFit, cols: readonly FeatureId[], row: Partial<FeatureRow>) => sigmoid(scoreWith(fit, cols, row).eta);

// ------------------------------------------------------------------ independence clusters

/** Spearman correlation of two equal-length columns (pairs with a null are dropped). Null with fewer than 10 pairs or no spread. */
export function spearman(a: ReadonlyArray<number | null>, b: ReadonlyArray<number | null>): number | null {
  const xa: number[] = [];
  const xb: number[] = [];
  for (let i = 0; i < a.length; i++) {
    const u = a[i];
    const v = b[i];
    if (u == null || v == null || !Number.isFinite(u) || !Number.isFinite(v)) continue;
    xa.push(u);
    xb.push(v);
  }
  if (xa.length < 10) return null;
  const ra = percentileRanks(xa) as number[];
  const rb = percentileRanks(xb) as number[];
  const n = ra.length;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += ra[i];
    mb += rb[i];
  }
  ma /= n;
  mb /= n;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < n; i++) {
    sab += (ra[i] - ma) * (rb[i] - mb);
    saa += (ra[i] - ma) ** 2;
    sbb += (rb[i] - mb) ** 2;
  }
  if (!(saa > 0) || !(sbb > 0)) return null;
  return sab / Math.sqrt(saa * sbb);
}

/** Single-linkage clusters of ids whose |rho| >= threshold. `rho(i, j)` may return null (never joins). Order follows `ids`. */
export function clustersOf<T extends string>(ids: readonly T[], rho: (a: T, b: T) => number | null, threshold = CLUSTER_RHO): T[][] {
  const parent = ids.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const r = rho(ids[i], ids[j]);
      if (r != null && Math.abs(r) >= threshold) parent[find(j)] = find(i);
    }
  const groups = new Map<number, T[]>();
  ids.forEach((id, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), id]);
  });
  return [...groups.values()];
}

// ------------------------------------------------------------------ verdicts

export type HorizonJudge = {
  gainBase: number | null;
  gainMom: number | null;
  logLossBetter: boolean;
  pBh: number | null;
  earlyBase: number | null;
  earlyMom: number | null;
  lateBase: number | null;
  lateMom: number | null;
  slope: number | null;
  months: number;
  placeboPass: boolean;
};
export type HorizonVerdict = "passed" | "no edge" | "too few to tell" | "void";

export function horizonVerdict(j: HorizonJudge): HorizonVerdict {
  if (j.months < MIN_MONTHS) return "too few to tell";
  const pass =
    (j.gainBase ?? 0) > 0 &&
    (j.gainMom ?? 0) > 0 &&
    j.logLossBetter &&
    j.pBh != null &&
    j.pBh < 0.05 &&
    (j.earlyBase ?? 0) > 0 &&
    (j.earlyMom ?? 0) > 0 &&
    (j.lateBase ?? 0) > 0 &&
    (j.lateMom ?? 0) > 0 &&
    j.slope != null &&
    j.slope >= SLOPE_RANGE[0] &&
    j.slope <= SLOPE_RANGE[1];
  if (j.placeboPass) return "void";
  return pass ? "passed" : "no edge";
}

export type FileVerdict = "passed" | "passed in part" | "no edge" | "too few to tell" | "void";
export function fileVerdict(vs: readonly HorizonVerdict[]): FileVerdict {
  if (!vs.length) return "too few to tell";
  if (vs.every((v) => v === "passed")) return "passed";
  if (vs.some((v) => v === "passed")) return "passed in part";
  if (vs.every((v) => v === "too few to tell")) return "too few to tell";
  if (vs.every((v) => v === "void")) return "void";
  return "no edge";
}

export type Coverage = { inside: number | null; below10: number | null; above90: number | null; belowMedian: number | null; n: number };
/** Registered bands: 80% interval 76-84%, each tail 7-13%, below the median 45-55%. */
export function coverageOk(c: Coverage): boolean {
  const within = (x: number | null, lo: number, hi: number) => x != null && x >= lo && x <= hi;
  return c.n > 0 && within(c.inside, 0.76, 0.84) && within(c.below10, 0.07, 0.13) && within(c.above90, 0.07, 0.13) && within(c.belowMedian, 0.45, 0.55);
}
export function quantileVerdict(all: Coverage, early: Coverage, late: Coverage, months: number): "calibrated" | "not calibrated" | "too few to tell" {
  if (months < MIN_MONTHS) return "too few to tell";
  return coverageOk(all) && coverageOk(early) && coverageOk(late) ? "calibrated" : "not calibrated";
}

/** Empirical quantile (linear interpolation) of a sorted array. */
export function quantileSorted(xs: readonly number[], q: number): number | null {
  if (!xs.length) return null;
  const pos = (xs.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo);
}

// ------------------------------------------------------------------ results file shape

export type HorizonResult = {
  h: Horizon;
  predictions: number;
  months: number;
  baseRate: number | null;
  brier: { model: number | null; base: number | null; momentum: number | null };
  logLoss: { model: number | null; base: number | null; momentum: number | null };
  gainBase: { mean: number | null; t: number | null; p: number | null };
  gainMom: { mean: number | null; t: number | null; p: number | null };
  primaryP: number | null;
  bhP: number | null;
  early: { from: string | null; to: string | null; months: number; gainBase: number | null; gainMom: number | null };
  late: { from: string | null; to: string | null; months: number; gainBase: number | null; gainMom: number | null };
  calibration: { slope: number | null; intercept: number | null };
  placebo: { gainBase: number | null; t: number | null; early: number | null; late: number | null; passes: boolean };
  quantiles: { all: Coverage; early: Coverage; late: Coverage; verdict: "calibrated" | "not calibrated" | "too few to tell"; z: { q10: number | null; q50: number | null; q90: number | null } };
  /** Up rate by the model's predicted chance in fifths (descriptive). */
  reliability: Array<{ p: number | null; rate: number | null; n: number }>;
  verdict: HorizonVerdict;
  why: string;
  fit: FrozenFit | null;
  momentumFit: FrozenFit | null;
  frozenBase: number | null;
};

export type DriversHistory = {
  registerId: string;
  status: "scored" | "not run";
  generatedAt: string | null;
  entrySha256: string | null;
  verdict: FileVerdict | "not run";
  headline: string;
  coverage: { sampleDates: number; stockDates: number; distinct: number; from: string | null; to: string | null; predictedFrom: string | null; predictedTo: string | null; optionsFrom: string | null };
  horizons: HorizonResult[];
  /** Mean Spearman rho between features across stocks (FEATURE_IDS order; null where undefined). */
  rho: Array<Array<number | null>>;
  clusters: FeatureId[][];
  missing: string[];
  caveats: string[];
};

export const MISSING_ENGINES: readonly string[] = [
  "Fundamentals and estimate revisions: no free point-in-time history (sec.gov refuses this machine).",
  "Institutional holdings and insider trades: no free point-in-time history here (sec.gov refuses this machine).",
  "News and sentiment: GDELT and reddit are refused; the site's headline store has no multi-year history.",
  "Corporate events other than earnings dates (offerings, buybacks, index adds): no free dated history here.",
  "Macro surprise (actual vs consensus): no stored history of consensus.",
  "Order book and aggressive volume: paid data only.",
  "Borrow fee, utilization and short interest as a share of float: paid or not point-in-time.",
];

/** Chance in words: "went up 53 in 100 times". */
export const inHundred = (p: number | null | undefined) => (p == null || !Number.isFinite(p) ? dash : `${Math.round(p * 100)} in 100`);
