// buys13: the steadier stock list's forward record, in shadow (register 2026-12-28-buys13-steady-buy-forward, written before
// this file; every number is fixed there and in 2026-12-28-buys13-steady-buy-noise). Pure parts: one session's list, its
// grade with companies that stop trading left in, the statistic a registered look reads, and the counts that may be read
// before one. Nothing here is shown on a page.
import { tToZ } from "../bp7/sequential.ts";
import { gradeCompany, type How, type Window } from "../buys7/accel.ts";
import { nw6 } from "../ratings6/study.ts";
import * as B from "./study.ts";

export const STEADY_ID = "2026-12-28-buys13-steady-buy-forward";
export const STEADY_KIND = "buys13-steady-day", STEADY_KIND_20 = "buys13-steady-20", STEADY_CARD_KEY = "buys13-steady-card";
export const S13 = { version: "steady-v1", from: "2027-01-04", close: 5, dv: 2e7, closes: 253, minPool: 450, h: 20, block: 20, minBlockSessions: 5, decided: 0.99, waitSessions: 3, usualCost: 0.0022, roundTrip: 0.005, half: 0.005, ruleOut: 2.39, jump: 3 } as const;

export type Left = "price or trading" | "closes" | "value" | "company number" | "10-K or 10-Q";
/** One Screener row of the session. `closes`: on SPY's newest 253 sessions, null when any is missing; `builtClose`: the close on the day the listing's value was read. */
export type SteadyInput = { symbol: string; close: number; dollarVol: number | null; dvBasis: string | null; verdict: number | null; cap: number | null; sector: string | null; company: string | null; reports: boolean; closes: readonly number[] | null; builtClose: number | null };
export type SteadyDetail = {
  registerId: string; version: string; day: string; beta: number; poolBeta: number;
  /** [symbol, close, share of the pool, share of the list], the largest first. */
  rows: Array<[symbol: string, close: number, share: number, weight: number]>;
  counts: { pool: number; buys: number; held: number; active: number; left: Record<Left, number> };
};

const returnsOf = (c: readonly number[]) => c.slice(1).map((x, i) => x / c[i] - 1);
const r6 = (x: number) => Math.round(x * 1e6) / 1e6, r8 = (x: number) => Math.round(x * 1e8) / 1e8;

/** The session's list, or why there is none. */
export function steadyOf(day: string, inputs: readonly SteadyInput[], spy: readonly number[]): SteadyDetail | string {
  if (spy.length !== S13.closes || spy.some((x) => !(x > 0))) return "SPY's stored closes are too few";
  const spyR = returnsOf(spy), left: Record<Left, number> = { "price or trading": 0, closes: 0, value: 0, "company number": 0, "10-K or 10-Q": 0 };
  const ok = new Map<string, { x: SteadyInput; beta: number; vol: number }>(), candidates: B.Candidate[] = [];
  for (const x of inputs) {
    if (!(x.close >= S13.close) || x.dvBasis !== "usual" || !((x.dollarVol ?? 0) >= S13.dv)) { left["price or trading"]++; continue; }
    const c = x.closes;
    if (!c || c.length !== S13.closes || c.some((v) => !(v > 0))) { left.closes++; continue; }
    if (!((x.cap ?? 0) > 0)) { left.value++; continue; }
    if (!x.company) { left["company number"]++; continue; }
    if (!x.reports) { left["10-K or 10-Q"]++; continue; }
    // As the study: a day's move of more than 3 times either way is not read into the beta or the swing.
    const r = returnsOf(c), use = r.map((v) => v + 1 <= S13.jump && v + 1 >= 1 / S13.jump), beta = B.betaOf(r.filter((_, i) => use[i]), spyR.filter((_, i) => use[i]));
    const g = r.map((v, i) => (use[i] ? Math.log(1 + v) : null)).slice(-B.K13.vol).filter((v): v is number => v != null), mu = g.reduce((a, v) => a + v, 0) / g.length;
    if (beta == null || !g.length) { left.closes++; continue; }
    ok.set(x.symbol, { x, beta, vol: Math.sqrt(g.reduce((a, v) => a + (v - mu) ** 2, 0) / g.length) });
    candidates.push({ id: x.symbol, company: x.company, cap: x.cap! * (x.builtClose! > 0 ? c[c.length - 1] / x.builtClose! : 1), dv: x.dollarVol!, sector: x.sector || "Other" });
  }
  const pool = B.poolOf(candidates);
  if (pool.length < S13.minPool) return `only ${pool.length} companies can be read (${S13.minPool} needed; left out for ${Object.entries(left).map(([k, n]) => `${k} ${n}`).join(", ")})`;
  const named = pool.map((p) => ({ ...p, buy: (ok.get(p.id)!.x.verdict ?? 0) >= 1, vol: ok.get(p.id)!.vol })), w = B.steadyWeights(named);
  const betaBy = (of: (p: B.PoolName) => number) => r6(pool.reduce((a, p) => a + of(p) * ok.get(p.id)!.beta, 0));
  return {
    registerId: STEADY_ID, version: S13.version, day, beta: betaBy((p) => w.get(p.id)!), poolBeta: betaBy((p) => p.share),
    rows: pool.map((p) => [p.id, ok.get(p.id)!.x.close, r8(p.share), r8(Math.max(0, w.get(p.id)!))]),
    counts: { pool: pool.length, buys: named.filter((x) => x.buy).length, held: [...w.values()].filter((v) => v > 1e-9).length, active: r6(B.activeShare(w, pool)), left },
  };
}

export type SteadyOutcome = {
  registerId: string; day: string; horizonDay: string; spy: number;
  /** The list after its market tilt and its cost; the pool after its market tilt; the list with every stopped company at a total loss. */
  net: number; pool: number; netStoppedAtZero: number;
  cost: number; turnover: number | null; leftOutMoney: number; counts: Record<How | "split", number>;
};
/** The share of the list's money that has a close at the horizon (the grading wait). */
export const steadyShare = (d: SteadyDetail, horizonDay: string, windows: ReadonlyMap<string, Window>): number => {
  const all = d.rows.reduce((a, r) => a + r[3], 0);
  return d.rows.reduce((a, r) => a + (r[3] > 0 && windows.get(r[0])?.closes.some(([x]) => x === horizonDay) ? r[3] : 0), 0) / all;
};
/** One session's grade. `next`: the list written at the horizon, or null when none was. */
export function gradeSteady(d: SteadyDetail, horizonDay: string, windows: ReadonlyMap<string, Window>, spyCloses: readonly [number | null, number | null], next: SteadyDetail | null): SteadyOutcome | null {
  if (!(Number(spyCloses[0]) > 0) || !(Number(spyCloses[1]) > 0)) return null;
  const spy = Number(spyCloses[1]) / Number(spyCloses[0]) - 1, counts: SteadyOutcome["counts"] = { "at H": 0, renamed: 0, stopped: 0, gap: 0, deal: 0, "left out": 0, split: 0 };
  const got = d.rows.map(([s, c0, share, weight]) => {
    const g = gradeCompany(windows.get(s) ?? null, c0, d.day, horizonDay);
    if (weight > 0) { counts[g.how]++; if (g.split) counts.split++; }
    return { s, share, weight, ret: g.ret, stopped: g.how === "stopped" };
  });
  const mean = (w: (x: (typeof got)[number]) => number, zero = false) => { let a = 0, b = 0; for (const x of got) if (x.ret != null) { a += w(x) * (zero && x.stopped ? -1 : x.ret); b += w(x); } return b > 0 ? a / b : null; };
  const list = mean((x) => x.weight), pool = mean((x) => x.share), zero = mean((x) => x.weight, true);
  if (list == null || pool == null || zero == null) return null;
  const grew = new Map(got.map((x) => [x.s, 1 + (x.ret ?? 0)])), weights = (r: SteadyDetail["rows"]) => new Map(r.filter((x) => x[3] > 0).map((x) => [x[0], x[3]]));
  const turnover = next ? B.turnover(weights(d.rows), weights(next.rows), (s) => grew.get(s) ?? 1) : null, cost = turnover == null ? S13.usualCost : turnover * S13.roundTrip;
  return { registerId: STEADY_ID, day: d.day, horizonDay, spy, net: list - d.beta * spy - cost, pool: pool - d.poolBeta * spy, netStoppedAtZero: zero - d.beta * spy - cost, cost, turnover, leftOutMoney: got.reduce((a, x) => a + (x.ret == null ? x.weight : 0), 0), counts };
}

export type SteadyLook = { rows: number; z: number | null; otherBarsOk: boolean; mean: number | null; overPool: number | null; halfPointRuledOut: boolean | null };
/** The registered statistic. `at`: whole NYSE sessions from the first written session to an outcome's own. */
export function steadyLook(outs: readonly SteadyOutcome[], at: (day: string) => number): SteadyLook {
  const by = new Map<number, SteadyOutcome[]>(), avg = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  for (const o of outs) { const b = Math.floor(at(o.day) / S13.block); by.set(b, [...(by.get(b) ?? []), o]); }
  const blocks = [...by].filter(([, v]) => v.length >= S13.minBlockSessions).sort((a, b) => a[0] - b[0]).map(([, v]) => [avg(v.map((o) => o.net))!, avg(v.map((o) => o.net - o.pool))!] as const);
  const xs = blocks.map((b) => b[0]), t = nw6(xs, 1).t, mean = avg(xs), overPool = avg(blocks.map((b) => b[1])), cut = Math.floor(xs.length / 2);
  // The standard error itself: the t of the same blocks moved to a mean of 1 is 1 over it, also when their own mean is 0.
  const unit = mean == null ? null : nw6(xs.map((x) => x - mean + 1), 1).t, se = unit ? 1 / unit : null;
  return { rows: blocks.length, z: t == null ? null : tToZ(t, blocks.length), otherBarsOk: cut > 0 && avg(xs.slice(0, cut))! > 0 && avg(xs.slice(cut))! > 0 && (overPool ?? 0) > 0, mean, overPool, halfPointRuledOut: se == null || mean == null ? null : mean + S13.ruleOut * se < S13.half };
}

/** What may be read before a look: counts only, never a return. */
export type SteadyCard = { registerId: string; written: number; firstDay: string | null; lastDay: string | null; graded: number; newest: SteadyDetail["counts"] | null; beta: number | null; stopped: number; leftOut: number };
