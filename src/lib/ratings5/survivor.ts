// ratings5 item 2: how much testing on survivors moved the earlier price-only results (register
// 2026-12-22-ratings5-survivorship-measure). Pure: the server part (survivor.server.ts) reads the Tiingo store and keeps
// totals only. Print filter and fallen rule as register family tiingo-2026-12-09; rules as scripts/rule-sweep-lib.mjs and
// src/lib/cheap-screen.ts armBTop. Each universe (every sampled name, survivors only) is ranked on its own, as each test
// would have been run on it.
import { readings, RULES, monthCuts, WINDOW } from "../../../scripts/rule-sweep-lib.mjs";
import { armBTop } from "../cheap-screen.ts";
import { printFilter } from "../tiingo-research.ts";
import { neweyWest } from "../learn/wl-model.ts";

export const SURVIVOR5_ID = "2026-12-22-ratings5-survivorship-measure";
export const SURVIVOR5_KEY = "ratings5-survivor";
export const SURVIVOR5_VERSION = "r5s-1";
export const S5 = { monthlyFrom: "2004-01", cheapFrom: "2005-01-03", cheapStep: 20, cheapH: 20, minPrice: 5, cheapMin: 1, cheapMax: 10, aliveFrom: "2026-11-01", fallenLoss: 0.3, fallenUnder: 2, fallenBack: 126, minNames: 10 } as const;
export const MONTHLY_RULES = ["B12", "B14", "B17", "B20"] as const;
export type Group = (typeof MONTHLY_RULES)[number] | "armB";

export type Bar5 = { date: string; close: number; adj: number };
/** One sampled ticker on the shared calendar: daily bars by master index (NaN where none), alive or stopped. */
export type Series5 = { alive: boolean; raw: Float64Array; adj: Float64Array; first: number; last: number };

/** Puts one ticker's bars on the master calendar, applying the print filter (bad prints become NaN; breaks kept). */
export function onMaster(bars: readonly Bar5[], master: readonly string[], alive: boolean): Series5 & { breaks: Set<number> } {
  const at = new Map(master.map((d, i) => [d, i]));
  const raw = new Float64Array(master.length).fill(Number.NaN), adj = new Float64Array(master.length).fill(Number.NaN);
  const kept = bars.filter((b) => at.has(b.date) && b.adj > 0 && b.close > 0);
  const pf = printFilter(kept.map((b) => b.adj));
  const bad = new Set(pf.bad);
  const breaks = new Set<number>();
  kept.forEach((b, i) => {
    const m = at.get(b.date) as number;
    if (bad.has(i)) return;
    raw[m] = b.close;
    adj[m] = b.adj;
  });
  for (const i of pf.breaks) breaks.add(at.get(kept[i].date) as number);
  const ms = kept.map((b) => at.get(b.date) as number);
  return { alive, raw, adj, first: ms.length ? ms[0] : -1, last: ms.length ? ms[ms.length - 1] : -1, breaks };
}

/** The index of the last master session of each calendar month (month-ends), with its month. */
export function monthEnds(master: readonly string[]): Array<{ month: string; m: number }> {
  const out: Array<{ month: string; m: number }> = [];
  for (let i = 0; i < master.length; i++) if (i + 1 === master.length || master[i + 1].slice(0, 7) !== master[i].slice(0, 7)) out.push({ month: master[i].slice(0, 7), m: i });
  return out;
}

/** The last stored session of a series at or before master index m within (lo, m]; -1 if none. */
function lastAtOrBefore(s: Series5, m: number, lo: number): number {
  for (let i = m; i > lo; i--) if (Number.isFinite(s.adj[i])) return i;
  return -1;
}

const spans = (s: Series5 & { breaks: Set<number> }, a: number, b: number): boolean => { for (const k of s.breaks) if (k > a && k <= b) return true; return false; };

/**
 * The return from master index m to `to`, or to the series' last bar when it stopped trading before `to` (with the
 * fallen rule: a last raw close under $2, or under half its raw close 126 sessions before, loses a further 30%).
 * Null when a living series has no close at `to`, or the window spans a break.
 */
export function forward(s: Series5 & { breaks: Set<number> }, m: number, to: number, fallen = true): number | null {
  if (!(s.adj[m] > 0)) return null;
  const end = s.last;
  if (to <= end) {
    const j = lastAtOrBefore(s, to, m);
    if (j < 0 || to - j > 3 || spans(s, m, j)) return null;
    return s.adj[j] / s.adj[m] - 1;
  }
  if (s.alive || end <= m) return null; // a living series without its later bar: not labelled
  if (spans(s, m, end)) return null;
  let r = s.adj[end] / s.adj[m] - 1;
  if (fallen) {
    const back = lastAtOrBefore(s, end - S5.fallenBack, Math.max(-1, end - S5.fallenBack - 10));
    const weak = s.raw[end] < S5.fallenUnder || (back >= 0 && s.raw[end] < s.raw[back] / 2);
    if (weak) r = (1 + r) * (1 - S5.fallenLoss) - 1;
  }
  return r;
}

type Period = { key: string; groups: Record<Group, { all: number | null; surv: number | null }>; bench: { all: number | null; surv: number | null }; names: { all: number; surv: number }; stoppedShare: Record<Group, number | null> };
const mean = (xs: readonly number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** One universe's monthly flags: the four rules on its own cuts. */
function monthlyFlags(rows: Array<{ q: number; r: Record<string, number | null>; next: number }>): Record<string, number[]> {
  const cuts = monthCuts(rows.map((x) => x.r));
  const out: Record<string, number[]> = {};
  for (const id of MONTHLY_RULES) {
    const rule = RULES.find((x: { id: string }) => x.id === id);
    out[id] = rows.filter((x) => rule.test(x.r, cuts)).map((x) => x.next);
  }
  return out;
}

/** Every month-end's groups and benchmark, on all names and on survivors only. */
export function monthlyPeriods(series: ReadonlyArray<Series5 & { breaks: Set<number> }>, master: readonly string[], fallen = true): Period[] {
  const ends = monthEnds(master);
  const out: Period[] = [];
  for (let e = WINDOW - 1; e + 1 < ends.length; e++) {
    if (ends[e].month < S5.monthlyFrom) continue;
    const rows: Array<{ q: number; alive: boolean; r: Record<string, number | null>; next: number }> = [];
    series.forEach((s, q) => {
      const ix: number[] = [];
      for (let k = e - (WINDOW - 1); k <= e; k++) { const j = lastAtOrBefore(s, ends[k].m, k > 0 ? ends[k - 1].m : -1); if (j < 0) return; ix.push(j); }
      if (spans(s, ix[0], ix[ix.length - 1])) return;
      if (!(s.raw[ix[ix.length - 1]] >= S5.minPrice)) return;
      const r = readings(ix.map((j) => s.adj[j]));
      if (!r) return;
      const next = forward(s, ix[ix.length - 1], ends[e + 1].m, fallen);
      if (next == null) return;
      rows.push({ q, alive: s.alive, r, next });
    });
    const surv = rows.filter((x) => x.alive);
    if (rows.length < S5.minNames || surv.length < S5.minNames) continue;
    const fa = monthlyFlags(rows), fs = monthlyFlags(surv);
    const stopped = monthlyFlagsStopped(rows, series);
    const groups = {} as Period["groups"];
    for (const id of MONTHLY_RULES) groups[id] = { all: mean(fa[id]), surv: mean(fs[id]) };
    groups.armB = { all: null, surv: null };
    out.push({ key: ends[e].month, groups, bench: { all: mean(rows.map((x) => x.next)), surv: mean(surv.map((x) => x.next)) }, names: { all: rows.length, surv: surv.length }, stoppedShare: { ...stopped, armB: null } });
  }
  return out;
}

function monthlyFlagsStopped(rows: Array<{ q: number; alive: boolean; r: Record<string, number | null> }>, series: ReadonlyArray<Series5>): Record<(typeof MONTHLY_RULES)[number], number | null> {
  const cuts = monthCuts(rows.map((x) => x.r));
  const out = {} as Record<(typeof MONTHLY_RULES)[number], number | null>;
  for (const id of MONTHLY_RULES) {
    const rule = RULES.find((x: { id: string }) => x.id === id);
    const f = rows.filter((x) => rule.test(x.r, cuts));
    out[id] = f.length ? f.filter((x) => !series[x.q].alive).length / f.length : null;
  }
  return out;
}

/** Every 20th session's Under $10 arm B and its cheap-stock benchmark, on all names and on survivors only. */
export function cheapPeriods(series: ReadonlyArray<Series5 & { breaks: Set<number> }>, master: readonly string[], fallen = true): Period[] {
  const out: Period[] = [];
  const start = master.findIndex((d) => d >= S5.cheapFrom);
  if (start < 0) return out;
  for (let m = Math.max(start, 20); m + S5.cheapH < master.length; m += S5.cheapStep) {
    const rows: Array<{ sym: string; alive: boolean; ret20: number; next: number }> = [];
    series.forEach((s, q) => {
      if (!(s.adj[m] > 0) || !(s.adj[m - 20] > 0)) return;
      if (!(s.raw[m] >= S5.cheapMin && s.raw[m] < S5.cheapMax)) return;
      let n = 0;
      for (let i = m - 20; i <= m; i++) if (Number.isFinite(s.adj[i])) n++;
      if (n < 21 - 3 || spans(s, m - 20, m)) return;
      const next = forward(s, m, m + S5.cheapH, fallen);
      if (next == null) return;
      rows.push({ sym: String(q), alive: s.alive, ret20: s.adj[m] / s.adj[m - 20] - 1, next });
    });
    const surv = rows.filter((x) => x.alive);
    if (rows.length < S5.minNames || surv.length < S5.minNames) continue;
    const ta = armBTop(rows.map((x) => ({ symbol: x.sym, ret20: x.ret20 }))), ts = armBTop(surv.map((x) => ({ symbol: x.sym, ret20: x.ret20 })));
    const ga = rows.filter((x) => ta.has(x.sym)), gs = surv.filter((x) => ts.has(x.sym));
    const groups = { B12: { all: null, surv: null }, B14: { all: null, surv: null }, B17: { all: null, surv: null }, B20: { all: null, surv: null }, armB: { all: mean(ga.map((x) => x.next)), surv: mean(gs.map((x) => x.next)) } } as Period["groups"];
    out.push({ key: master[m], groups, bench: { all: mean(rows.map((x) => x.next)), surv: mean(surv.map((x) => x.next)) }, names: { all: rows.length, surv: surv.length }, stoppedShare: { B12: null, B14: null, B17: null, B20: null, armB: ga.length ? ga.filter((x) => !x.alive).length / ga.length : null } });
  }
  return out;
}

const r6 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6);

/** The totals kept: per group, the shrink (gap on survivors minus gap on all names) with its Newey-West standard error. */
export function shrinkTotals(periods: readonly Period[], g: Group) {
  const xs: number[] = [], gapsAll: number[] = [], gapsSurv: number[] = [], stopped: number[] = [];
  for (const p of periods) {
    const a = p.groups[g].all, s = p.groups[g].surv;
    if (a == null || s == null || p.bench.all == null || p.bench.surv == null) continue;
    gapsAll.push(a - p.bench.all);
    gapsSurv.push(s - p.bench.surv);
    xs.push(s - p.bench.surv - (a - p.bench.all));
    if (p.stoppedShare[g] != null) stopped.push(p.stoppedShare[g] as number);
  }
  const nw = xs.length >= 3 ? neweyWest(xs, 1) : null;
  const se = nw && Number.isFinite(nw.t) && nw.t !== 0 ? Math.abs(nw.mean / nw.t) : null;
  return { group: g, periods: xs.length, shrink: r6(nw?.mean ?? mean(xs)), se: r6(se), flattered: nw != null && se != null && nw.mean > 2 * se, stoppedShareOfFlags: r6(mean(stopped)) };
}

export function benchTotals(periods: readonly Period[]) {
  const xs = periods.filter((p) => p.bench.all != null && p.bench.surv != null).map((p) => (p.bench.surv as number) - (p.bench.all as number));
  const nw = xs.length >= 3 ? neweyWest(xs, 1) : null;
  const se = nw && Number.isFinite(nw.t) && nw.t !== 0 ? Math.abs(nw.mean / nw.t) : null;
  return { periods: xs.length, survivorsMinusAll: r6(nw?.mean ?? mean(xs)), se: r6(se), namesAll: r6(mean(periods.map((p) => p.names.all))), namesSurvivors: r6(mean(periods.map((p) => p.names.surv))) };
}
