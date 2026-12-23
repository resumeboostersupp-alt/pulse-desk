// learn2 stage 2 (owner 2026-12-20, "Yes, register it"): the likely-laggard list's pure parts. Register
// 2026-12-20-learn2-laggard-forward fixes every number here. The job is laggard.server.ts; the frozen model is
// laggard-model.ts (scripts/learn2-wl.mjs freeze, copied from the Actions artifact unchanged).
// The inputs are computed with the history test's arithmetic (scripts/learn-wl-challenger.mjs makeExtra and
// scripts/learn2-wl.mjs buildRows); laggard.test.ts checks the two agree on the same series.
import { FEATURES, WINDOW, WL, applyIsotonic, chanceOf, featureRow, rankDate, type Champion, type Isotonic } from "./wl-model.ts";
import { SETTINGS } from "./wl-challengers.ts";
import { INPUTS, costRT, screenSeries } from "./learn2.ts";

export const LAGGARD_ID = "2026-12-20-learn2-laggard-forward";
export const LG_VERSION = "lg-1";
export const LIST_KIND = "learn2-laggard-list";
export const LIST_KEY = "learn2-laggards";
export const VERDICT_KEY = "learn2-laggard-verdict";
export const START = "2027-01-01";
export const HORIZON = 120;
export const NW_LAG = 5;
export const JUDGE_AT_LISTS = 24;
export const MIN_LISTS = 12;
export const JUDGE_ON = "2029-12-31";
export const PLACEBO_SEED = 20261220;
export const PLACEBO_VOID_T = 3;
export const MIN_NAMES = SETTINGS.minNamesA2;
export const TOP = 0.1;
// learn6 item 5: the history test (2026-12-19-learn2-wl-trade-less-history) did not pass (this arm led it, t 2.10, but
// failed Holm), so the words no longer say "tested" as if it had.
export const WORDING = "Likely laggard: led its history test but did not pass it; live record running";
export const WORDING_PASSED = "Likely laggard: passed live";

const MIN_PRICE = WL.minPrice, MIN_DVOL = WL.minDollarVol, GAP = 10, EARN_WINDOW = SETTINGS.earnWindow, PEERS_MIN = SETTINGS.peersMin;

/**
 * `dvol` (sig1, register 2026-12-23-sig1-laggard-dollar-volume): the live job's median 20-session dollar volume from
 * stored rows that carry a volume (closes_daily carries none); null = not enough stored, so not eligible. When it is
 * given, `v` is not read. The history code path never sets it.
 */
export type LiveSeries = { d: readonly string[]; c: readonly number[]; v: ReadonlyArray<number | null>; dvol?: number | null };
export type LiveInput = {
  day: string;
  /** Each stock's stored closes and volumes, oldest first, through `day` (adjusted closes). */
  series: ReadonlyMap<string, LiveSeries>;
  spy: { d: readonly string[]; c: readonly number[] };
  /** The last report day per symbol (kv earnings-reported). */
  reported: ReadonlyMap<string, string>;
  /** Industry label per symbol (the site's listed-stock data, as the history export used). */
  industry: ReadonlyMap<string, string>;
};
export type LiveRow = { symbol: string; close: number; dvol: number; cost: number; raw: Float64Array; rank: Float32Array };
export type Frozen = { version: string; champion: Champion; exMap: Isotonic };

/** The kept added inputs in their column order after the 21 (INPUTS order, those not among the 21). */
export const EXTRA = INPUTS.filter((n) => !(FEATURES as readonly string[]).includes(n));

function onOrAfter(days: readonly string[], day: string): number {
  let lo = 0, hi = days.length;
  while (lo < hi) { const md = (lo + hi) >> 1; if (days[md] < day) lo = md + 1; else hi = md; }
  return lo;
}

/**
 * Every eligible stock's inputs on `day`, ranked among the day's eligible stocks, laid out as the history rows: the
 * champion's 21 positions (a dropped input held at 0), then earnDrift, indRel63, earnAge; float32 as stored there.
 * Same steps as scripts/learn2-wl.mjs (screen S2/S3, eligibility, buildRows) and scripts/learn-wl-challenger.mjs
 * (makeExtra). Live has no split calendar: closes_daily is split-adjusted, so a split-like jump left in it is cut.
 */
export function liveRows(inp: LiveInput): LiveRow[] {
  const master = inp.spy.d.map((d) => d.slice(0, 10));
  const m = master.indexOf(inp.day);
  if (m < 0) return [];
  const mIdx = new Map(master.map((d, i) => [d, i]));
  const kept: Array<{ symbol: string; close: number; dvol: number; raw: Float64Array; own63: number }> = [];
  for (const [symbol, s0] of inp.series) {
    if (symbol === "SPY") continue;
    const sc = screenSeries(s0.c, null);
    if (sc.keep.length < WINDOW + 5) continue;
    const d = sc.keep.map((i) => s0.d[i].slice(0, 10));
    const c = sc.keep.map((i) => s0.c[i]);
    const v = sc.keep.map((i) => s0.v[i] ?? 0);
    const t = d.length - 1;
    if (d[t] !== inp.day || !(c[t] >= MIN_PRICE)) continue;
    const mi = (k: number) => mIdx.get(d[k]) ?? -1;
    if (mi(t - (WINDOW - 1)) < m - (WINDOW - 1) - GAP) continue;
    let dvol: number;
    if (s0.dvol !== undefined) dvol = s0.dvol ?? NaN;
    else {
      const dv: number[] = [];
      for (let i = t - 19; i <= t; i++) dv.push(c[i] * v[i]);
      dv.sort((a, b) => a - b);
      dvol = (dv[9] + dv[10]) / 2;
    }
    if (!(dvol >= MIN_DVOL)) continue;
    const spyAt = (k: number) => { const q = mi(k); return q >= 0 ? inp.spy.c[q] : NaN; };
    const sp = Array.from({ length: WINDOW }, (_, k) => spyAt(t - (WINDOW - 1) + k));
    const f = featureRow(c.slice(t - (WINDOW - 1), t + 1), sp);
    if (!f) continue;
    const raw = new Float64Array(f.length + EXTRA.length).fill(Number.NaN);
    raw.set(f);
    // earnDrift, earnAge: the latest report e (a session) at or before the day before; e within 63 sessions.
    const rep = inp.reported.get(symbol);
    if (rep) {
      const e = onOrAfter(master, rep.slice(0, 10));
      if (e >= 1 && e <= m - 1 && m - e <= EARN_WINDOW) {
        const i0 = d.indexOf(master[e - 1]), i1 = d.indexOf(master[e + 1]);
        if (i0 >= 0 && i1 >= 0 && i1 <= t) {
          raw[f.length + EXTRA.indexOf("earnDrift")] = c[i1] / c[i0] - spyAt(i1) / spyAt(i0);
          raw[f.length + EXTRA.indexOf("earnAge")] = m - e;
        }
      }
    }
    kept.push({ symbol, close: c[t], dvol, raw, own63: t >= 63 ? c[t] / c[t - 63] - 1 : NaN });
  }
  // indRel63: own 63-session return less the mean of the other eligible names of its industry (at least 5 others).
  const groups = new Map<string, number[]>();
  kept.forEach((k, i) => { const g = inp.industry.get(k.symbol); if (!g || !Number.isFinite(k.own63)) return; if (!groups.has(g)) groups.set(g, []); groups.get(g)!.push(i); });
  const col = FEATURES.length + EXTRA.indexOf("indRel63");
  for (const idx of groups.values()) {
    if (idx.length < PEERS_MIN + 1) continue;
    const tot = idx.reduce((a, i) => a + kept[i].own63, 0);
    for (const i of idx) kept[i].raw[col] = kept[i].own63 - (tot - kept[i].own63) / (idx.length - 1);
  }
  if (!kept.length) return [];
  const ranks = rankDate(kept.map((k) => k.raw));
  const keep = new Set<string>(INPUTS);
  return kept.map((k, i) => {
    const r = new Float32Array(FEATURES.length + EXTRA.length);
    FEATURES.forEach((name, a) => { r[a] = keep.has(name) ? ranks[i][a] : 0; });
    EXTRA.forEach((_, q) => { r[FEATURES.length + q] = ranks[i][FEATURES.length + q]; });
    return { symbol: k.symbol, close: k.close, dvol: k.dvol, cost: costRT(k.close, k.dvol), raw: k.raw, rank: r };
  });
}

export type ListRow = [symbol: string, close: number, cost: number, score: number];

/** The list: the top tenth by sell score (-(mapped excess) - cost), at least MIN_NAMES eligible, else null. */
export function laggardList(rows: readonly LiveRow[], model: Frozen): { eligible: number; list: ListRow[] } | null {
  if (rows.length < MIN_NAMES) return null;
  const scored = rows.map((r) => {
    const p = chanceOf(model.champion, r.rank);
    const score = -applyIsotonic(model.exMap, p) - r.cost;
    return [r.symbol, r.close, r.cost, Math.round(score * 1e6) / 1e6] as ListRow;
  });
  scored.sort((a, b) => b[3] - a[3] || (a[0] < b[0] ? -1 : 1));
  return { eligible: rows.length, list: scored.slice(0, Math.max(1, Math.floor(rows.length * TOP))) };
}

/** FNV-1a (32-bit) with the register's seed. */
export function fnv(text: string, seed = PLACEBO_SEED): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/** The placebo: as many eligible names as the list, by FNV-1a of symbol and day. */
export function placebo(rows: readonly LiveRow[], n: number, day: string): ListRow[] {
  return [...rows].sort((a, b) => fnv(`${a.symbol}|${day}`) - fnv(`${b.symbol}|${day}`)).slice(0, n).map((r) => [r.symbol, r.close, r.cost, 0] as ListRow);
}

/** Is `day` the first stored session of its month (given the stored SPY sessions), on or after START. */
export function isListDay(day: string, spyDays: readonly string[]): boolean {
  if (day < START) return false;
  const month = day.slice(0, 7);
  const first = spyDays.map((d) => d.slice(0, 10)).filter((d) => d.startsWith(month)).sort()[0];
  return first === day;
}

export type ListOutcome = { day: string; names: number; labelled: number; spy: number; mean: number; cost: number; L: number; hit: number; placeboL: number | null };

/** One list's grade. closes: symbol -> [close on the list day, last stored close at or before the 120th session]. */
export function gradeList(day: string, list: readonly ListRow[], plac: readonly ListRow[], closes: ReadonlyMap<string, [number | null, number | null]>): ListOutcome | null {
  const s = closes.get("SPY");
  if (!s || !(s[0]! > 0) || !(s[1]! > 0)) return null;
  const spy = s[1]! / s[0]! - 1;
  const leg = (rows: readonly ListRow[]) => {
    const rets: number[] = [], costs: number[] = [];
    let hit = 0;
    for (const [sym, close, cost] of rows) {
      const c = closes.get(sym);
      const c0 = c?.[0] ?? close, c1 = c?.[1] ?? null;
      if (!(c0 > 0) || !(c1! > 0)) continue;
      const r = c1! / c0 - 1;
      rets.push(r); costs.push(cost);
      if (spy - r > cost) hit++;
    }
    if (!rets.length) return null;
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const cost = costs.reduce((a, b) => a + b, 0) / costs.length;
    return { n: rets.length, mean, cost, L: spy - mean - cost, hit: hit / rets.length };
  };
  const a = leg(list);
  if (!a) return null;
  const p = leg(plac);
  return { day, names: list.length, labelled: a.n, spy, mean: a.mean, cost: a.cost, L: a.L, hit: a.hit, placeboL: p ? p.L : null };
}

export function nwT(xs: readonly number[], lag = NW_LAG): number | null {
  const n = xs.length;
  if (n < 3) return null;
  const mu = xs.reduce((a, b) => a + b, 0) / n;
  const e = xs.map((x) => x - mu);
  let v = e.reduce((a, x) => a + x * x, 0) / n;
  const L = Math.min(lag, n - 1);
  for (let k = 1; k <= L; k++) { let c = 0; for (let i = k; i < n; i++) c += e[i] * e[i - k]; v += 2 * (1 - k / (L + 1)) * (c / n); }
  return v > 0 ? mu / Math.sqrt(v / n) : null;
}

export type LiveRecord = { lists: number; meanL: number | null; t: number | null; hit: number | null };
export function liveRecord(outcomes: readonly ListOutcome[]): LiveRecord {
  const xs = outcomes.map((o) => o.L);
  return { lists: xs.length, meanL: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null, t: nwT(xs), hit: xs.length ? outcomes.reduce((a, o) => a + o.hit, 0) / xs.length : null };
}

export type LaggardJudgement = { registerId: string; judgedOn: string; lists: number; meanL: number | null; t: number | null; placeboT: number | null; verdict: "passed" | "did not pass" | "too few to tell" | "void" };

export const isDue = (today: string, graded: number): boolean => today >= JUDGE_ON || graded >= JUDGE_AT_LISTS;

export function judge(outcomes: readonly ListOutcome[], today: string): LaggardJudgement {
  const rec = liveRecord(outcomes);
  const pl = outcomes.map((o) => o.placeboL).filter((x): x is number => x != null);
  const placeboT = nwT(pl);
  let verdict: LaggardJudgement["verdict"];
  if (rec.lists < MIN_LISTS) verdict = "too few to tell";
  else if (placeboT != null && Math.abs(placeboT) >= PLACEBO_VOID_T) verdict = "void";
  else verdict = (rec.meanL ?? 0) > 0 && (rec.t ?? -Infinity) >= 2 ? "passed" : "did not pass";
  return { registerId: LAGGARD_ID, judgedOn: today, lists: rec.lists, meanL: rec.meanL, t: rec.t, placeboT, verdict };
}

/** The words a listed stock shows, or null when the warning is not shown (judged and not passed). */
export function warningWords(verdict: LaggardJudgement["verdict"] | null): string | null {
  if (verdict == null) return WORDING;
  return verdict === "passed" ? WORDING_PASSED : null;
}

/** One line for the live record beside the warning. */
export function recordLine(rec: LiveRecord): string {
  if (!rec.lists) return "no list graded yet";
  return `${rec.lists} list${rec.lists === 1 ? "" : "s"} graded: trailed SPY by ${((rec.meanL ?? 0) * 100).toFixed(1)}% over 120 sessions after costs on average (t ${rec.t == null ? "–" : rec.t.toFixed(1)})`;
}
