// Weekly (and, for currencies, monthly) ranges, issued the way register entry 2026-12-02-range-calibration tested them.
// Pure arithmetic: a line-by-line port of scripts/xasset-ranges-lib.mjs (loadYahoo, loadSeries, consts, the year-end
// list in prepare, forecastDaily, quantile7, sig) and of scripts/backtest-range-calibration.mjs (zValues, quantTable,
// and the issued range in its "site block"). Nothing here reads the network or the disk; the server function hands
// in Yahoo chart responses, and the test hands in the cached files the script used.
//
// What the results file holds and what it does not:
// - It holds the standardised-move quantiles per class and year (cells[i].models[m].quantiles, 4 significant
//   digits), the coverage figures, and the range issued at the last cached period end (site.markets).
// - It does NOT hold the HAR coefficients (b0..b3 and the residual variance s2) of any yearly refit: the script kept
//   them only in data/cache/xasset-forecasts-<class>.json, which the site cannot read. So the site refits them from
//   the live history exactly as the script does: ordinary least squares on every session from row M up to H rows
//   before the last session dated on or before 31 December of the year before, on the value-including-payouts
//   series (adjusted close) for funds and the quoted price for currencies.
// - A year after 2026 has no quantile row in the results file; quantilesFor() then builds it from the live history
//   of every series in the class by the same recipe (quantTable).
import type { RangeCalibration } from "./range-calibration-results.ts";

export const LEVELS = [0.5, 0.8, 0.95] as const;
export const PROBS = [0.025, 0.1, 0.25, 0.75, 0.9, 0.975] as const;
/** Indices into PROBS for the (lower, upper) quantile of each level. */
const QIDX: Record<number, [number, number]> = { 0.5: [2, 3], 0.8: [1, 4], 0.95: [0, 5] };
export const MIN_Z = [1000, 2500] as const;
export const HORIZONS = ["week", "month"] as const;
export type Horizon = 0 | 1;
export type Kind = "fund" | "fx" | "crypto";
export type ModelId = "har" | "ewma";

// ---------------- the classes the site may speak about ----------------
/** The eight classes of the test, in the results file's order (cells index = 2 x classIndex + horizon). */
export const CLASS_IDS = ["us-stock-funds", "foreign-stock-funds", "bond-funds", "commodity-funds", "crypto", "currencies", "us-long", "foreign-long"] as const;
export type ClassId = (typeof CLASS_IDS)[number];

/** Every market a card can carry, with the Yahoo symbol the test read and the class it was scored in. */
export const RANGE_MARKETS: Array<{ yahoo: string; ids: string[]; cls: ClassId; kind: Kind }> = [
  { yahoo: "SPY", ids: ["SPY"], cls: "us-stock-funds", kind: "fund" },
  { yahoo: "IWM", ids: ["IWM"], cls: "us-stock-funds", kind: "fund" },
  { yahoo: "VNQ", ids: ["VNQ"], cls: "us-stock-funds", kind: "fund" },
  { yahoo: "EFA", ids: ["EFA"], cls: "foreign-stock-funds", kind: "fund" },
  { yahoo: "EEM", ids: ["EEM"], cls: "foreign-stock-funds", kind: "fund" },
  { yahoo: "TLT", ids: ["TLT"], cls: "bond-funds", kind: "fund" },
  { yahoo: "IEF", ids: ["IEF"], cls: "bond-funds", kind: "fund" },
  { yahoo: "GLD", ids: ["GLD"], cls: "commodity-funds", kind: "fund" },
  { yahoo: "DBC", ids: ["DBC"], cls: "commodity-funds", kind: "fund" },
  { yahoo: "BTC-USD", ids: ["BTC-USD", "BTC"], cls: "crypto", kind: "crypto" },
  { yahoo: "ETH-USD", ids: ["ETH-USD", "ETH"], cls: "crypto", kind: "crypto" },
  { yahoo: "EURUSD=X", ids: ["EURUSD=X", "EURUSD"], cls: "currencies", kind: "fx" },
  { yahoo: "JPY=X", ids: ["JPY=X", "USDJPY"], cls: "currencies", kind: "fx" },
  { yahoo: "GBPUSD=X", ids: ["GBPUSD=X", "GBPUSD"], cls: "currencies", kind: "fx" },
];
/** The market entry for a page or row id (a fund symbol, a board id such as EURUSD, or a Yahoo symbol). */
export function marketFor(id: string) {
  return RANGE_MARKETS.find((m) => m.ids.includes(id)) ?? null;
}

// ---------------- dates (UTC calendar arithmetic, as the script) ----------------
const DAY = 86400000;
const fmtCache = new Map<string, Intl.DateTimeFormat>();
export function localDate(ms: number, tz: string): string {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
    fmtCache.set(tz, f);
  }
  return f.format(new Date(ms));
}
const toMs = (d: string) => Date.parse(d + "T00:00:00Z");
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const weekday = (d: string) => new Date(toMs(d)).getUTCDay();
export const mondayOf = (d: string) => fromMs(toMs(d) - ((weekday(d) + 6) % 7) * DAY);
export const addDays = (d: string, k: number) => fromMs(toMs(d) + k * DAY);
export const daysBetween = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY);
export function monthEnd(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return fromMs(Date.UTC(y, m, 0));
}
export const periodKey = (d: string, h: Horizon) => (h === 0 ? mondayOf(d) : d.slice(0, 7));
export const calEnd = (key: string, h: Horizon) => (h === 0 ? addDays(key, 6) : monthEnd(key));
const weekdaysBetween = (from: string, to: string) => {
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const w = weekday(d);
    if (w !== 0 && w !== 6) n++;
  }
  return n;
};

// ---------------- reading a Yahoo chart response (loadYahoo + loadSeries) ----------------
export type YahooChart = {
  chart?: {
    result?: Array<{
      meta?: { exchangeTimezoneName?: string };
      timestamp?: number[];
      indicators?: { quote?: Array<{ close?: Array<number | null>; high?: Array<number | null>; low?: Array<number | null> }>; adjclose?: Array<{ adjclose?: Array<number | null> }> };
    }> | null;
  };
};
export type Series = {
  kind: Kind;
  tz: string;
  /** dates[k] is the date of return ret[k] (from the previous kept row). */
  dates: string[];
  ret: Float64Array;
  /** The quoted price after each return (ranges are applied to the quoted close at the origin). */
  closes: number[];
  /** Rows dated on a Saturday or Sunday in the market's own time zone (the script refuses a currency with any). */
  weekendRows: number;
};

/**
 * One series from a Yahoo chart response, kept exactly as the script keeps it: rows dated in the exchange's own
 * time zone, rows on or after `cutoff` dropped, a null close or a missing or non-positive value dropped, a repeated
 * date replacing the row before it; funds on the adjusted close (value including payouts), others on the close.
 * Returns null when the response has no usable rows.
 */
export function seriesFromChart(json: YahooChart, kind: Kind, cutoff?: string): Series | null {
  const res = json?.chart?.result?.[0];
  const tz = res?.meta?.exchangeTimezoneName;
  const stamps = res?.timestamp;
  const q = res?.indicators?.quote?.[0];
  if (!res || !tz || !stamps || !q?.close) return null;
  const adj = res.indicators?.adjclose?.[0]?.adjclose;
  let weekendRows = 0;
  const dates: string[] = [], prices: number[] = [], closes: number[] = [];
  for (let k = 0; k < stamps.length; k++) {
    const date = localDate(stamps[k] * 1000, tz);
    if (cutoff && date >= cutoff) continue;
    const close = q.close[k];
    const price = kind === "fund" ? adj?.[k] : close;
    if (close == null || price == null || !(price > 0)) continue;
    const wd = weekday(date);
    if (wd === 0 || wd === 6) weekendRows++;
    if (dates.length && dates[dates.length - 1] === date) {
      prices[prices.length - 1] = price;
      closes[closes.length - 1] = close;
      continue;
    }
    dates.push(date); prices.push(price); closes.push(close);
  }
  if (prices.length < 2) return null;
  const ret = new Float64Array(prices.length - 1);
  for (let k = 1; k < prices.length; k++) ret[k - 1] = Math.log(prices[k] / prices[k - 1]);
  return { kind, tz, dates: dates.slice(1), ret, closes: closes.slice(1), weekendRows };
}

// ---------------- forecasts (consts, prepare's year-end list, forecastDaily) ----------------
export function consts(crypto: boolean, h: Horizon) {
  return crypto ? { H: h ? 30 : 7, D: 1, W: 7, M: 30, minN: h ? 10 : 2 } : { H: h ? 21 : 5, D: 1, W: 5, M: 22, minN: h ? 10 : 2 };
}

/** For refits: L_Y = the last index dated on or before 31 December of Y-1, for every Y from the first year + 1 to the last year + 1. */
export function yearEnds(dates: string[]): Array<{ Y: number; L: number }> {
  const y0 = Number(dates[0].slice(0, 4)), y1 = Number(dates[dates.length - 1].slice(0, 4));
  const out: Array<{ Y: number; L: number }> = [];
  let k = -1;
  for (let Y = y0 + 1; Y <= y1 + 1; Y++) {
    const lim = `${Y - 1}-12-31`;
    while (k + 1 < dates.length && dates[k + 1] <= lim) k++;
    out.push({ Y, L: k });
  }
  return out;
}

function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-300) return null;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

function prefixSq(ret: Float64Array) {
  const S = new Float64Array(ret.length + 1);
  for (let k = 0; k < ret.length; k++) S[k + 1] = S[k] + ret[k] * ret[k];
  return S;
}
function prefixSum(ret: Float64Array) {
  const C = new Float64Array(ret.length + 1);
  for (let k = 0; k < ret.length; k++) C[k + 1] = C[k] + ret[k];
  return C;
}

export type Refit = { year: number; fittedThrough: string; nTrain: number; b: number[]; s2: number };
/**
 * HAR (in volatility) refitted every 1 January on an expanding window, and EWMA 0.94: the daily ISSUED per-session
 * variance at every index (NaN where none). A copy of forecastDaily in scripts/xasset-ranges-lib.mjs.
 */
export function forecastDaily(ret: Float64Array, dates: string[], crypto: boolean, h: Horizon): { har: Float64Array; ewma: Float64Array; floored: Uint8Array; refits: Refit[] } {
  const { H, W, M } = consts(crypto, h);
  const N = ret.length;
  const S = prefixSq(ret);
  const ms = (a: number, b: number) => (S[b + 1] - S[a]) / (b - a + 1);
  const x = (i: number) => [1, Math.abs(ret[i]), Math.sqrt(ms(i - W + 1, i)), Math.sqrt(ms(i - M + 1, i))];
  const XtX = Array.from({ length: 4 }, () => new Float64Array(4));
  const Xty = new Float64Array(4);
  let yy = 0, nTrain = 0, nextI = M;
  const params = new Map<number, { b: number[]; s2: number }>();
  const refits: Refit[] = [];
  for (const { Y, L } of yearEnds(dates)) {
    if (L + 1 < 750) continue;
    for (let i = nextI; i + H <= L; i++) {
      const xi = x(i);
      const y = Math.sqrt(ms(i + 1, i + H));
      for (let a = 0; a < 4; a++) { Xty[a] += xi[a] * y; for (let b = 0; b < 4; b++) XtX[a][b] += xi[a] * xi[b]; }
      yy += y * y; nTrain++;
      nextI = i + 1;
    }
    const b = solve(XtX.map((r) => [...r]), [...Xty]);
    if (!b) continue;
    let bXy = 0, bXXb = 0;
    for (let a = 0; a < 4; a++) { bXy += b[a] * Xty[a]; for (let c = 0; c < 4; c++) bXXb += b[a] * XtX[a][c] * b[c]; }
    const s2 = Math.max(0, (yy - 2 * bXy + bXXb) / (nTrain - 4));
    params.set(Y, { b, s2 });
    refits.push({ year: Y, fittedThrough: dates[L], nTrain, b, s2 });
  }
  const har = new Float64Array(N).fill(NaN);
  const floored = new Uint8Array(N);
  for (let i = M; i < N; i++) {
    const p = params.get(Number(dates[i].slice(0, 4)));
    if (!p) continue;
    const xi = x(i);
    let yhat = p.b[0] + p.b[1] * xi[1] + p.b[2] * xi[2] + p.b[3] * xi[3];
    const fl = 0.25 * xi[3];
    if (yhat < fl) { yhat = fl; floored[i] = 1; }
    har[i] = yhat * yhat + p.s2;
  }
  const ewma = new Float64Array(N).fill(NaN);
  if (N > M) {
    ewma[M] = S[M + 1] / (M + 1);
    for (let t = M + 1; t < N; t++) ewma[t] = 0.94 * ewma[t - 1] + 0.06 * ret[t] * ret[t];
  }
  return { har, ewma, floored, refits };
}

// ---------------- standardised moves and their quantiles (zValues, quantTable, quantile7) ----------------
export function quantile7(sorted: ArrayLike<number>, p: number): number {
  const n = sorted.length;
  const hh = (n - 1) * p;
  const lo = Math.floor(hh);
  return lo + 1 < n ? sorted[lo] + (hh - lo) * (sorted[lo + 1] - sorted[lo]) : sorted[lo];
}

/** z_i = sum r(i+1..i+H) / sqrt(H v_i), dated by the end of the window, for i from M. */
export function zValues(s: Series, v: Float64Array, h: Horizon): Array<{ end: string; z: number }> {
  const { H, M } = consts(s.kind === "crypto", h);
  const C = prefixSum(s.ret);
  const out: Array<{ end: string; z: number }> = [];
  for (let i = M; i + H < s.ret.length; i++) {
    if (!(v[i] > 0)) continue;
    out.push({ end: s.dates[i + H], z: (C[i + H + 1] - C[i + 1]) / Math.sqrt(H * v[i]) });
  }
  return out;
}

/** The quantile set for year Y: every z in the class whose window ends on or before 31 December of Y-1. null below the minimum count. */
export function quantTableYear(zLists: Array<Array<{ end: string; z: number }>>, Y: number, h: Horizon): { count: number; q: number[] | null } {
  const lim = `${Y - 1}-12-31`;
  const vals: number[] = [];
  for (const list of zLists) for (const e of list) if (e.end <= lim) vals.push(e.z);
  if (vals.length < MIN_Z[h]) return { count: vals.length, q: null };
  const sorted = Float64Array.from(vals).sort();
  return { count: vals.length, q: PROBS.map((p) => quantile7(sorted, p)) };
}

// ---------------- rounding as printed ----------------
export function sig(v: number | null | undefined, d = 5): number | null {
  if (v == null || !Number.isFinite(v)) return null;
  return Number(v.toPrecision(d));
}

// ---------------- the issued range ----------------
export type IssuedRange = {
  originDate: string;
  targetPeriod: string;
  targetDate: string;
  rows: number;
  /** The quoted close at the origin (6 significant digits, as the script prints it). */
  priceAtOrigin: number;
  /** [level, low log move, high log move, low price, high price], printed like the results file (4 and 6 significant digits). */
  ranges: Array<[number, number, number, number, number]>;
};

/**
 * Where the issuing clock stands on `today` (a date in the market's own time zone): the period that has not yet
 * ended. The script's rule: the next session after the last finished day starts the target period, weekends
 * skipped (not for coins); the origin is the last row before that period starts.
 */
export function targetPeriod(today: string, h: Horizon, crypto: boolean): { key: string; start: string; target: string } {
  let d = today;
  while (!crypto && (weekday(d) === 0 || weekday(d) === 6)) d = addDays(d, 1);
  const key = periodKey(d, h);
  return { key, start: h === 0 ? key : `${key}-01`, target: calEnd(key, h) };
}

/** The index of the origin row: the last row dated before `start`. -1 when none. */
export function originIndex(dates: string[], start: string): number {
  let t = dates.length - 1;
  while (t >= 0 && dates[t] >= start) t--;
  return t;
}

/** The range issued at origin t for the target period, from the per-session variance v[t] and a quantile set q (PROBS order). */
export function issueRange(s: Series, v: Float64Array, t: number, period: { key: string; start: string; target: string }, h: Horizon, q: readonly number[]): IssuedRange | null {
  const crypto = s.kind === "crypto";
  const n = crypto ? daysBetween(period.start, period.target) + 1 : weekdaysBetween(period.start, period.target);
  const vt = v[t];
  if (t < 0 || !(vt > 0) || q.length !== PROBS.length || q.some((x) => !Number.isFinite(x))) return null;
  const sd = Math.sqrt(n * vt);
  const base = s.closes[t];
  return {
    originDate: s.dates[t],
    targetPeriod: period.key,
    targetDate: period.target,
    rows: n,
    priceAtOrigin: sig(base, 6)!,
    ranges: LEVELS.map((p) => {
      const lo = q[QIDX[p][0]] * sd, hi = q[QIDX[p][1]] * sd;
      return [p, sig(lo, 4)!, sig(hi, 4)!, sig(base * Math.exp(lo), 6)!, sig(base * Math.exp(hi), 6)!] as [number, number, number, number, number];
    }),
  };
}

/** Whether an origin is fresh: a row inside the period just before the target period (no gap of a whole period). */
export function originIsFresh(originDate: string, period: { start: string }, h: Horizon): boolean {
  const prevStart = h === 0 ? addDays(period.start, -7) : `${periodKey(addDays(period.start, -1), 1)}-01`;
  return originDate >= prevStart && originDate < period.start;
}

// ---------------- what the results file lets the site say ----------------
export type ClassFacts = {
  cls: ClassId;
  label: string;
  horizon: (typeof HORIZONS)[number];
  /** Registered: a range is shown only where this is true (and only for markets that carry a card). */
  showRange: boolean;
  verdict: string;
  /** The model that issues the range (shown cells only). */
  model: ModelId | null;
  /** Shown cells: share held, ended below and ended above at 50, 80 and 95 in 100, from models[siteModel].pooled. */
  held: Array<{ level: number; held: number; below: number; above: number }> | null;
  /** Shown cells: first and last year of the history the forecast never scored (halves[0].from .. halves[1].to). */
  fromYear: string | null;
  toYear: string | null;
  widthLabel: string | null;
  partlySeenLabel: string | null;
  touchedBy: string;
  /** Not-calibrated cells: 80-in-100 held share from HAR, or from EWMA when HAR reads 'too few to tell'. */
  notCalibratedHeld80: number | null;
  /** True for the cells that read 'too few to tell'. */
  tooFew: boolean;
};

type Cell = RangeCalibration["cells"][number];
type ModelBlock = Cell["models"]["har"];

export function classFacts(rc: RangeCalibration): ClassFacts[] {
  return rc.cells
    .map((cell, i) => ({ cell, i }))
    .filter(({ i }) => i < 12) // the French classes are evidence only, never a card
    .map(({ cell, i }) => {
      const cls = CLASS_IDS[Math.floor(i / 2)];
      const model = (cell.siteModel === "har" || cell.siteModel === "ewma" ? cell.siteModel : null) as ModelId | null;
      const shown = cell.showRange && model != null;
      const m: ModelBlock | null = model ? (cell.models[model] as ModelBlock) : null;
      const pooledOf = (mb: ModelBlock) => mb.pooled.map((lv) => ({ level: lv.level, held: Number(lv.coverage[0]), below: Number(lv.lowerMiss[0]), above: Number(lv.upperMiss[0]) }));
      const tooFew = cell.verdict === "too few to tell";
      const notCal = !shown && !tooFew ? (cell.models.har.verdict === "too few to tell" ? cell.models.ewma : cell.models.har) : null;
      return {
        cls,
        label: cell.label,
        horizon: cell.horizon as ClassFacts["horizon"],
        showRange: shown,
        verdict: cell.verdict,
        model: shown ? model : null,
        held: shown && m ? pooledOf(m) : null,
        fromYear: shown && m ? (m.halves[0].from ?? "").slice(0, 4) || null : null,
        toYear: shown && m ? (m.halves[1].to ?? "").slice(0, 4) || null : null,
        widthLabel: cell.widthLabel,
        partlySeenLabel: cell.partlySeenLabel,
        touchedBy: cell.touchedBy,
        notCalibratedHeld80: notCal ? Number(notCal.pooled[1].coverage[0]) : null,
        tooFew,
      };
    });
}

/** The registered quantile set for a class, horizon, model and year, if the results file holds it (4 significant digits). */
export function storedQuantiles(rc: RangeCalibration, cls: ClassId, h: Horizon, model: ModelId, Y: number): number[] | null {
  const cell = rc.cells[2 * CLASS_IDS.indexOf(cls) + h];
  const row = (cell?.models[model] as ModelBlock | undefined)?.quantiles?.find((r) => r[0] === Y);
  return row ? row.slice(2).map(Number) : null;
}

/**
 * Issue the range for every series of one class at one horizon, on `today` (a date in each market's own time zone,
 * given as a function of the time zone). The quantile set comes from the results file when it holds the origin's
 * year, else from all the class's series by the tested recipe. A series whose origin is stale, has no forecast, or
 * (a currency) has a weekend row returns null.
 */
export function issueClass(
  rc: RangeCalibration,
  cls: ClassId,
  h: Horizon,
  model: ModelId,
  series: Array<{ yahoo: string; s: Series | null }>,
  todayIn: (tz: string) => string,
): Array<{ yahoo: string; issued: IssuedRange | null; quantileSource: "results file" | "live history" | null }> {
  const ready = series.map(({ yahoo, s }) => {
    if (!s) return { yahoo, s, fc: null };
    if (s.kind === "fx" && s.weekendRows > 0) return { yahoo, s: null, fc: null };
    return { yahoo, s, fc: forecastDaily(s.ret, s.dates, s.kind === "crypto", h) };
  });
  const allPresent = ready.every((r) => r.s && r.fc);
  const liveTables = new Map<number, number[] | null>();
  const live = (Y: number): number[] | null => {
    if (!allPresent) return null; // the recipe pools every series of the class
    if (!liveTables.has(Y)) {
      const zl = ready.map((r) => zValues(r.s!, r.fc![model], h));
      liveTables.set(Y, quantTableYear(zl, Y, h).q);
    }
    return liveTables.get(Y) ?? null;
  };
  // The results file prints quantiles to 4 significant digits, which moves the 6th digit of a price. So the full
  // quantiles are rebuilt by the recipe, and used only when they agree with the results file to every printed digit;
  // otherwise (the live history was revised, or a series is missing) the results file's own values are used.
  // A year the results file does not hold comes from the recipe alone.
  const quantilesFor = (Y: number): { q: number[] | null; src: "results file" | "live history" | null } => {
    const stored = storedQuantiles(rc, cls, h, model, Y);
    const q = live(Y);
    if (stored) return q && q.every((v, j) => sig(v, 4) === stored[j]) ? { q, src: "results file" } : { q: stored, src: "results file" };
    return { q, src: q ? "live history" : null };
  };
  return ready.map(({ yahoo, s, fc }) => {
    if (!s || !fc) return { yahoo, issued: null, quantileSource: null };
    const period = targetPeriod(todayIn(s.tz), h, s.kind === "crypto");
    const t = originIndex(s.dates, period.start);
    if (t < 0 || !originIsFresh(s.dates[t], period, h)) return { yahoo, issued: null, quantileSource: null };
    const { q, src } = quantilesFor(Number(s.dates[t].slice(0, 4)));
    if (!q) return { yahoo, issued: null, quantileSource: null };
    const issued = issueRange(s, fc[model], t, period, h, q);
    return { yahoo, issued, quantileSource: issued ? src : null };
  });
}
