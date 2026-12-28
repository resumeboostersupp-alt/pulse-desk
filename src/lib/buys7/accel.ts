// buys7: the ten fastest revenue accelerations as a forward record, in shadow (registers
// 2026-12-28-buys7-ten-fastest-forward-60 and -120, written before this file; every number here is fixed there). Pure
// parts: which report counts, the list, the grade of a company that stopped trading, and the statistic a registered look
// reads. The acceleration itself is buys2's own code, unchanged. Nothing here is shown on a page.
import { B2, isAcceleration } from "../learn/buys2.ts";
import { costOf } from "../learn/wl-model.ts";
import { FEATURES, chain, classify, features, paceOf } from "../revgrowth.ts";
import { fnv1a } from "../signals/forward.ts";
import { tToZ } from "../bp7/sequential.ts";
import { nw6 } from "../ratings6/study.ts";
import { nextSession, sessionCloseMs, sessionsBetween } from "../nyse-calendar.ts";
import { splitMultiple } from "../value/score.ts";

export const LIST_KIND = "buys7-accel-list";
export const CARD_KEY = "buys7-accel-card";
export const HORIZONS = [60, 120] as const;
export type Horizon = (typeof HORIZONS)[number];
export const registerIdOf = (h: Horizon): string => `2026-12-28-buys7-ten-fastest-forward-${h}`;
export const outcomeKind = (h: Horizon): string => `buys7-accel-${h}`;
export const A1 = { version: "accel10-v1", names: 10, close: B2.minClose, dv: B2.minDollarVol, bars: 252, maxAge: B2.revMaxAge, quarters: 7, every: 5, firstSession: "2026-12-28", base: 200, seed: 20281228, minCompanies: 100, minNames: B2.minBuys, decided: 0.9, waitSessions: 3, jump: B2.jump } as const;

// ------------------------------------------------------------------ which report counts

/** What the kept copy of a company's filings holds (kv sec-fundamentals): when it was read, its newest period and that period's filed day, its quarters. */
export type KeptReport = { at: number | null; filed: string | null; newestEnd: string | null; quarters: ReadonlyArray<readonly [end: string, revenue: number | null, operatingCashFlow?: number | null]> };
export type Unusable = "no copy" | "copy read after the close" | "filed on or after the session" | "report too old" | "newest period has no revenue" | "quarter missing" | typeof PART_REVENUE;
export type Report = { cls: string; accel: boolean; speed: number };

/**
 * audit29 (register 2026-12-28-audit29-accel-partial-revenue-left-out): cash from operations above revenue in every one of
 * the quarters read means the copy's revenue is a part of it (a landlord's fees without its rent). One missing figure keeps the company.
 */
export const PART_REVENUE = "copy holds part of revenue";
const partRevenue = (k: KeptReport): boolean => {
  const read = k.quarters.filter((q) => q[1] != null && Number.isFinite(q[1]) && q[0] <= k.newestEnd!).sort((a, b) => (a[0] < b[0] ? 1 : -1)).slice(0, A1.quarters);
  return read.length === A1.quarters && read.every(([, rev, ocf]) => ocf != null && Number.isFinite(ocf) && ocf > rev!);
};

/** A company's newest report as the list may read it on `day`, or why it may not. Never an older quarter in its place. */
export function reportOn(k: KeptReport | null | undefined, day: string): Report | Unusable {
  if (!k || !k.newestEnd || !k.filed || !k.quarters.length || k.at == null) return "no copy";
  const close = sessionCloseMs(day);
  if (close == null || !(k.at < close)) return "copy read after the close";
  if (!(k.filed < day)) return "filed on or after the session";
  if (sessionsBetween(nextSession(k.filed), day) > A1.maxAge) return "report too old";
  const qs = k.quarters.filter((q): q is readonly [string, number] => q[1] != null && Number.isFinite(q[1])).map(([end, val]) => ({ end, val }));
  if (!qs.some((q) => q.end === k.newestEnd)) return "newest period has no revenue";
  const R = chain(qs.filter((q) => q.end <= k.newestEnd!));
  if (R.length < A1.quarters) return "quarter missing";
  const cls = classify(R), x = features(R);
  if (cls === "ok" && partRevenue(k)) return PART_REVENUE;
  const grow = R[0] > 0 && R[4] > 0 ? R[0] / R[4] - 1 : null;
  return { cls, accel: isAcceleration({ t: k.filed, cls, grow, pace: paceOf(R), x }), speed: x ? x[FEATURES.indexOf("g0")] - x[FEATURES.indexOf("g1")] : 0 };
}

// ------------------------------------------------------------------ the list

export type Company = { symbol: string; close: number; dollarVol: number | null; dvBasis: string | null; bars: number; blankCheck: boolean };
export const inUniverse = (c: Company): boolean => c.close >= A1.close && c.dvBasis === "usual" && (c.dollarVol ?? 0) >= A1.dv && c.bars >= A1.bars && !c.blankCheck;
type Named = [symbol: string, close: number];
export type ListDetail = { registerIds: string[]; version: string; day: string; names: Named[]; base: Named[]; counts: { universe: number; ok: number; accelerating: number; left: Record<string, number> } };

/** The session's list. `companies`: the universe, one share class a company. */
export function listOf(day: string, companies: readonly Company[], kept: ReadonlyMap<string, KeptReport>): ListDetail {
  const left: Record<string, number> = {};
  const ok: Array<{ c: Company; r: Report; h: number }> = [];
  for (const c of companies.filter(inUniverse)) {
    const r = reportOn(kept.get(c.symbol), day);
    const why = typeof r === "string" ? r : r.cls === "ok" ? null : `class ${r.cls}`;
    if (why || typeof r === "string") left[why!] = (left[why!] ?? 0) + 1;
    else ok.push({ c, r, h: fnv1a(`${c.symbol}|${day}`, A1.seed) });
  }
  const byHash = (a: { c: Company; h: number }, b: { c: Company; h: number }) => a.h - b.h || (a.c.symbol < b.c.symbol ? -1 : 1);
  const fast = ok.filter((x) => x.r.accel).sort((a, b) => b.r.speed - a.r.speed || byHash(a, b));
  const top = fast.slice(0, A1.names), named = new Set(top.map((x) => x.c.symbol));
  const out = (xs: typeof ok): Named[] => xs.map((x) => [x.c.symbol, x.c.close]);
  return {
    registerIds: HORIZONS.map(registerIdOf), version: A1.version, day, names: out(top),
    base: out(ok.filter((x) => !named.has(x.c.symbol)).sort(byHash).slice(0, A1.base)),
    counts: { universe: companies.filter(inUniverse).length, ok: ok.length, accelerating: fast.length, left },
  };
}
/** Whether the newest closed session gets a list, given the last one written. */
export const listDue = (last: string | null, day: string): boolean => day >= A1.firstSession && (last == null || sessionsBetween(last, day) >= A1.every);

// ------------------------------------------------------------------ one company's window

export type Split = { day: string; factor: number };
/** What the store holds of a company from the list's session on. `adjusted`: closes already on one share basis. */
export type Window = { closes: ReadonlyArray<readonly [day: string, close: number]>; adjusted: boolean; laterThan: string | null; splits: readonly Split[]; renamed?: boolean; deal?: number | null };
export type How = "at H" | "renamed" | "stopped" | "gap" | "deal" | "left out";
export type Graded = { ret: number | null; how: How; split: boolean };

/**
 * The company's return from the list's session to `h` (register: stoppedCompanies). `written` is its close on the list.
 * A pack holds closes as traded, except after a full re-read, when every close is on the new share basis: the stored
 * close of the list's own session tells which, so a split is multiplied out once and never twice.
 */
export function gradeCompany(w: Window | null, written: number, day: string, h: string): Graded {
  const inside = (w?.closes ?? []).filter(([d, c]) => d >= day && d <= h && c > 0).slice().sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const splits = (w?.splits ?? []).map((s) => ({ day: s.day, ratio: s.factor }));
  const M = splitMultiple(splits, day, h);
  const own = inside[0]?.[0] === day ? inside[0][1] : null;
  const asTraded = !w?.adjusted && (own == null || Math.abs(Math.log(own / written)) <= Math.abs(Math.log((own / written) * M)));
  const start = own ?? (asTraded ? written : written / M);
  const path: Array<[string, number]> = inside.map(([d, c]) => [d, asTraded ? c * splitMultiple(splits, day, d) : c]);
  if (own == null) path.unshift([day, start]);
  const split = M !== 1;
  const near = (a: string, b: string) => splits.some((s) => Math.abs(Date.parse(s.day) - Date.parse(b)) <= 5 * 86_400_000 || (s.day > a && s.day <= b));
  for (let i = 1; i < path.length; i++) if (path[i][1] / path[i - 1][1] > A1.jump && !near(path[i - 1][0], path[i][0])) return { ret: null, how: "left out", split };
  const last = path[path.length - 1];
  if (last[0] === h) return { ret: last[1] / start - 1, how: w?.renamed ? "renamed" : "at H", split };
  if (w?.deal != null && w.deal > 0) return { ret: (w.deal * (asTraded ? M : 1)) / start - 1, how: "deal", split };
  return { ret: last[1] / start - 1, how: w?.laterThan != null && w.laterThan > h ? "gap" : "stopped", split };
}

// ------------------------------------------------------------------ one list's grade

type Counts = Record<How | "split", number>;
export type Arm = { n: number; mean: number | null; hits: number; /** The mean with every stopped company at a total loss. */ meanStoppedAtZero: number | null; counts: Counts };
export type Outcome = { registerId: string; day: string; horizonDay: string; spy: number; rule: Arm; base: Arm; names: Array<[symbol: string, net: number | null, how: How]> };
export function gradeList(d: ListDetail, h: Horizon, horizonDay: string, windows: ReadonlyMap<string, Window>, spyCloses: readonly [number | null, number | null]): Outcome | null {
  if (!(Number(spyCloses[0]) > 0) || !(Number(spyCloses[1]) > 0)) return null;
  const spy = Number(spyCloses[1]) / Number(spyCloses[0]) - 1;
  const names: Outcome["names"] = [];
  const arm = (list: readonly Named[], keep: boolean): Arm => {
    const counts: Counts = { "at H": 0, renamed: 0, stopped: 0, gap: 0, deal: 0, "left out": 0, split: 0 };
    const xs: number[] = [], zero: number[] = [];
    for (const [s, c0] of list) {
      const g = gradeCompany(windows.get(s) ?? null, c0, d.day, horizonDay);
      counts[g.how]++;
      if (g.split) counts.split++;
      const net = g.ret == null ? null : g.ret - spy - costOf(c0);
      if (keep) names.push([s, net, g.how]);
      if (net == null) continue;
      xs.push(net);
      zero.push(g.how === "stopped" ? -1 - spy - costOf(c0) : net);
    }
    const mean = (v: readonly number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
    return { n: xs.length, mean: mean(xs), hits: xs.filter((x) => x > 0).length, meanStoppedAtZero: mean(zero), counts };
  };
  return { registerId: registerIdOf(h), day: d.day, horizonDay, spy, rule: arm(d.names, true), base: arm(d.base, false), names };
}
/** The share of a list's names with a close at the horizon (the grading wait). */
export const shareAt = (d: ListDetail, horizonDay: string, windows: ReadonlyMap<string, Window>): number =>
  d.names.length ? d.names.filter(([s]) => windows.get(s)?.closes.some(([x]) => x === horizonDay)).length / d.names.length : 1;

// ------------------------------------------------------------------ the registered statistic

export type AccelLook = { rows: number; z: number | null; otherBarsOk: boolean; vsSpy: number | null; vsBase: number | null };
/** `lists`: the session of every list written; `at`: whole NYSE sessions from the first list's session to a list's own. A block with a list not graded yet is not read. */
export function accelLook(outs: readonly Outcome[], lists: readonly string[], h: Horizon, at: (day: string) => number): AccelLook {
  const graded = new Set(outs.map((o) => o.day));
  const block = (day: string) => Math.floor(at(day) / h);
  const open = new Set(lists.filter((d) => !graded.has(d)).map(block));
  const by = new Map<number, Array<[number, number]>>();
  for (const o of outs) {
    if (o.rule.n < A1.minNames || o.rule.mean == null || o.base.mean == null || open.has(block(o.day))) continue;
    by.set(block(o.day), [...(by.get(block(o.day)) ?? []), [o.rule.mean, o.rule.mean - o.base.mean]]);
  }
  const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const blocks = [...by].filter(([, v]) => v.length >= h / 10).sort((a, b) => a[0] - b[0]).map(([, v]) => [mean(v.map((x) => x[0]))!, mean(v.map((x) => x[1]))!] as const);
  const cut = Math.floor(blocks.length / 2);
  const col = (k: 0 | 1) => {
    const xs = blocks.map((b) => b[k]), t = nw6(xs, 1).t;
    return { mean: mean(xs), z: t == null ? null : tToZ(t, blocks.length), halves: cut > 0 && mean(xs.slice(0, cut))! > 0 && mean(xs.slice(cut))! > 0 };
  };
  const [spy, base] = [col(0), col(1)];
  return { rows: blocks.length, z: spy.z == null || base.z == null ? null : Math.min(spy.z, base.z), otherBarsOk: spy.halves && base.halves, vsSpy: spy.mean, vsBase: base.mean };
}

/** What may be read before a look: counts only, never a return. */
export type AccelCard = { registerIds: string[]; written: number; firstDay: string | null; lastDay: string | null; newest: ListDetail["counts"] | null; graded: Record<string, number>; stopped: Record<string, number> };
