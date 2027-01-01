// audit36: four forward records that had no judge, pure. Each figure is worked out twice: the "again" functions are the
// second program. The numbers are the entries' own; records.test.ts holds them to the register's words.
//   2026-12-07-news-press-events-forward               what follows a contract, FDA or offering item (a part a kind)
//   2026-12-07-explosive-direction-commodity-forward   the ten-session call after an unusual commodity move
//   2026-12-25-src2-cflmi-unemployment-chance-forward  the Chicago Fed's forecast as a chance, against the price
//   2026-12-07-crypto-drivers-forward                  two models of a coin's direction over 1, 7 and 30 days
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { brier, fitLogistic, pinball, QUANT_TAUS } from "../crypto-drivers.ts";
import { mulberry32 } from "../models8/score.ts";
import { cell as newsCell, EVENT_RECORD_RULE as NEWS, type EventRecordRow, type RecordKind } from "../news-events.ts";
import { neweyWestT } from "../signals/forward.ts";
import { bothAbove, halves, mean, nwAgain } from "./sums.ts";

export const NEWS_ID = "2026-12-07-news-press-events-forward", CALLS_ID = "2026-12-07-explosive-direction-commodity-forward";
export const FED_ID = "2026-12-25-src2-cflmi-unemployment-chance-forward", COINS_ID = "2026-12-07-crypto-drivers-forward";
export const RULE = {
  calls: { at: 150, on: "2027-12-31", few: 40, t: 1.96, cost: 0.001 },
  fed: { pairs: 60, months: 4, on: "2028-01-01", fewPairs: 20, fewMonths: 3, draws: 2000, seed: 20261225, level: 0.9 },
  coins: { on: "2027-06-30", horizons: [1, 7, 30] as const, days: 120, t: 2, slope: [0.5, 1.5] as const, draws: 200, seed: 20261207, voidShare: 0.1 },
} as const;
const FEW = "too few to tell", YES = "passes", NO = "does not pass";
/** A plain t: the mean over its own standard error. */
const plainT = (xs: readonly number[]): number | null => { const n = xs.length, m = mean(xs); if (n < 3 || m == null) return null; const sd = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1)); return sd > 1e-12 ? m / (sd / Math.sqrt(n)) : null; };
/** The same from the sum and the sum of squares. */
const plainAgain = (xs: readonly number[]): number | null => { let s = 0, q = 0; for (const x of xs) { s += x; q += x * x; } const n = xs.length, v = (n * q - s * s) / (n - 1); return n < 3 || !(v > 1e-20) ? null : s / Math.sqrt(v); };

// ---------------------------------------------------------------- what follows a news item
export type NewsRead = { h: number; rows: number; sessions: number; mean: number | null; t: number | null; halves: [number | null, number | null]; verdict: string };
export const newsRead = (rows: readonly EventRecordRow[], kind: RecordKind): NewsRead[] => NEWS.horizons.map((h) => { const c = newsCell(rows, kind, h, true); return { h, rows: c.rows, sessions: c.sessions, mean: c.meanExcess, t: c.t, halves: [c.firstHalf, c.secondHalf], verdict: c.verdict === "passed" ? YES : c.verdict === "did not pass" ? NO : FEW }; });
export function newsAgain(rows: readonly EventRecordRow[], kind: RecordKind): NewsRead[] {
  return ([1, 5, 20] as const).map((h) => {
    const xs = rows.flatMap((r) => { const [x, b] = [r[`r${h}`], r[`b${h}`]]; return r.kind === kind && typeof x === "number" && typeof b === "number" ? [{ d: r.day, x: x - b }] : []; }).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
    const days: number[] = [];
    for (let i = 0; i < xs.length; ) { let j = i, s = 0; while (j < xs.length && xs[j]!.d === xs[i]!.d) s += xs[j++]!.x; days.push(s / (j - i)); i = j; }
    const t = plainAgain(days), hv = halves(days), m = mean(days);
    const one = hv.every((x) => x != null && x > 0) || hv.every((x) => x != null && x < 0);
    return { h, rows: xs.length, sessions: days.length, mean: m, t, halves: hv, verdict: days.length < 30 ? FEW : one && t != null && t * t >= 4 ? YES : NO };
  });
}

// ---------------------------------------------------------------- the call after an unusual commodity move
export type CallDay = { day: string; calls: ReadonlyArray<{ id: string; call: 1 | -1; s: 1 | -1; r: number }> };
type Side = { hit: number | null; mean: number | null };
export type CallRead = { days: number; calls: number; rule: Side; same: Side; opposite: Side; t: number | null; halves: [number | null, number | null]; up: number; down: number; alwaysUpHit: number | null; markets: Record<string, number> };
/** The days up to the one that brings the 150th call: later ones are not read. */
export function callsUpTo(days: readonly CallDay[]): CallDay[] { const out: CallDay[] = []; let n = 0; for (const d of [...days].sort((a, b) => (a.day < b.day ? -1 : 1))) { if (n >= RULE.calls.at) break; out.push(d); n += d.calls.length; } return out; }
export function callsRead(all: readonly CallDay[]): CallRead {
  const days = callsUpTo(all).filter((d) => d.calls.length), flat = days.flatMap((d) => d.calls), cost = RULE.calls.cost, markets: Record<string, number> = {};
  for (const c of flat) markets[c.id] = (markets[c.id] ?? 0) + 1;
  const side = (of: (c: (typeof flat)[number]) => number): Side => ({ hit: mean(flat.map((c) => (of(c) * c.r > 0 ? 1 : 0))), mean: mean(flat.map((c) => of(c) * c.r - cost)) });
  const per = days.map((d) => mean(d.calls.map((c) => c.call * c.r - cost))!);
  return { days: days.length, calls: flat.length, rule: side((c) => c.call), same: side((c) => c.s), opposite: side((c) => -c.s), t: plainT(per), halves: halves(per), up: flat.filter((c) => c.call === 1).length, down: flat.filter((c) => c.call === -1).length, alwaysUpHit: mean(flat.map((c) => (c.r > 0 ? 1 : 0))), markets };
}
export function callsAgain(all: readonly CallDay[]): CallRead {
  const z = { n: 0, hit: 0, sum: 0, sHit: 0, sSum: 0, oHit: 0, up: 0, rise: 0 }, per: number[] = [], markets: Record<string, number> = {};
  for (const d of Object.values(Object.fromEntries(all.map((x) => [x.day, x]))).sort((a, b) => a.day.localeCompare(b.day))) {
    if (z.n >= 150) break;
    let s = 0;
    for (const c of d.calls) { const x = c.call > 0 ? c.r : -c.r, y = c.s > 0 ? c.r : -c.r; s += x; z.n++; z.sum += x; z.sSum += y; if (x > 0) z.hit++; if (y > 0) z.sHit++; if (y < 0) z.oHit++; if (c.call > 0) z.up++; if (c.r > 0) z.rise++; markets[c.id] = 1 + (markets[c.id] ?? 0); }
    if (d.calls.length) per.push(s / d.calls.length - 0.001);
  }
  const of = (x: number) => (z.n ? x / z.n : null), net = (x: number) => (z.n ? x / z.n - 0.001 : null);
  return { days: per.length, calls: z.n, rule: { hit: of(z.hit), mean: net(z.sum) }, same: { hit: of(z.sHit), mean: net(z.sSum) }, opposite: { hit: of(z.oHit), mean: net(-z.sSum) }, t: plainAgain(per), halves: halves(per), up: z.up, down: z.n - z.up, alwaysUpHit: of(z.rise), markets };
}
export function callsWord(r: CallRead): string {
  const C = RULE.calls;
  if (r.calls < C.few) return FEW;
  const hit = r.rule.hit! > 0.5 && r.rule.hit! > r.same.hit! && r.rule.hit! > r.opposite.hit!, gain = r.rule.mean! > 0 && r.rule.mean! > r.same.mean! && r.rule.mean! > r.opposite.mean!;
  return hit && gain && r.t != null && r.t >= C.t ? YES : NO;
}

// ---------------------------------------------------------------- the Chicago Fed's forecast against the price
/** A graded chance and the first price written after it. */
export type FedPair = { q: string; day: string; month: string; ours: number; price: number; y: 0 | 1; forecast: number | null; rung: number | null };
export type FedRead = { pairs: number; months: number; mean: number | null; low: number | null; high: number | null; miss: { ours: number | null; price: number | null }; halves: [number | null, number | null] };
const interval = (xs: number[]): [number | null, number | null] => { const v = xs.sort((a, b) => a - b), n = v.length, tail = (1 - RULE.fed.level) / 2; return n ? [v[Math.floor(tail * n + 1e-9)]!, v[Math.ceil((1 - tail) * n - 1e-9) - 1]!] : [null, null]; };
export function fedRead(pairs: readonly FedPair[]): FedRead {
  const F = RULE.fed, d = (p: FedPair) => (p.price - p.y) ** 2 - (p.ours - p.y) ** 2, months = [...new Set(pairs.map((p) => p.month))].sort(), by = new Map(months.map((m) => [m, pairs.filter((p) => p.month === m).map(d)]));
  const rand = mulberry32(F.seed), draws: number[] = [];
  if (pairs.length) for (let k = 0; k < F.draws; k++) draws.push(mean(months.flatMap(() => by.get(months[Math.floor(rand() * months.length)]!)!))!);
  const [low, high] = interval(draws);
  return { pairs: pairs.length, months: months.length, mean: mean(pairs.map(d)), low, high, miss: { ours: mean(pairs.map((p) => brier(p.ours, p.y))), price: mean(pairs.map((p) => brier(p.price, p.y))) }, halves: halves(months.map((m) => mean(by.get(m)!)!)) };
}
export function fedAgain(pairs: readonly FedPair[]): FedRead {
  const sums: Record<string, [number, number]> = {};
  let [ours, price] = [0, 0];
  for (const p of pairs) { const g = (sums[p.month] ??= [0, 0]); g[0]++; g[1] += (p.price - p.ours) * (p.price + p.ours - 2 * p.y); ours += (p.ours - p.y) ** 2; price += (p.price - p.y) ** 2; }
  const g = Object.keys(sums).sort().map((k) => sums[k]!), n = pairs.length, next = mulberry32(20261225), means = new Float64Array(n ? 2000 : 0);
  for (let k = 0; k < means.length; k++) { let c = 0, s = 0; for (let j = 0; j < g.length; j++) { const x = g[Math.trunc(next() * g.length)]!; c += x[0]; s += x[1]; } means[k] = s / c; }
  means.sort();
  return { pairs: n, months: g.length, mean: n ? (price - ours) / n : null, low: n ? means[100]! : null, high: n ? means[1899]! : null, miss: { ours: n ? ours / n : null, price: n ? price / n : null }, halves: halves(g.map(([c, s]) => s / c)) };
}
export function fedWord(r: FedRead): string {
  const F = RULE.fed;
  if (r.pairs < F.fewPairs || r.months < F.fewMonths) return FEW;
  return r.mean! <= 0 || r.high! < 0 ? NO : r.low! > 0 ? YES : FEW;
}

// ---------------------------------------------------------------- two models of a coin's direction
export type CoinRow = { coin: string; day: string; vol90: number | null; p0: number | null; p: Partial<Record<string, number | null>>; f: ReadonlyArray<{ h: number; base: number; momentum: number; pA: number; pB: number; q10: number | null; q50: number | null; q90: number | null }> };
type Gain = { mean: number | null; t: number | null };
export type CoinCell = { arm: "A" | "B"; h: number; rows: number; days: number; vsBase: Gain; halves: [number | null, number | null]; vsMomentum: Gain; slope: number | null; placeboPassing: number; verdict: string };
type Unit = { up: 0 | 1; base: number; momentum: number; said: number };
const shown = (p: number) => Math.min(1 - 1e-6, Math.max(1e-6, p));
const gainsOf = (days: readonly (readonly Unit[])[], against: "base" | "momentum") => days.map((us) => mean(us.map((u) => brier(u[against], u.up) - brier(u.said, u.up)))!);
const slopeOf = (us: readonly Unit[]): number | null => (us.length ? fitLogistic(us.map((u) => [Math.log(shown(u.said) / (1 - shown(u.said)))]), us.map((u) => u.up), 0)[1]! : null);
function coinStats(days: readonly (readonly Unit[])[], h: number) {
  const b = gainsOf(days, "base"), m = gainsOf(days, "momentum");
  return { vsBase: { mean: mean(b), t: neweyWestT(b, h) }, halves: halves(b), vsMomentum: { mean: mean(m), t: neweyWestT(m, h) } };
}
/** Everything but the slope, which is worked out last: it is the slow one. */
const coinOk = (s: { vsBase: Gain; halves: [number | null, number | null]; vsMomentum: Gain }, slope: () => number | null): boolean => {
  const C = RULE.coins, clear = (g: Gain) => g.mean != null && g.mean > 0 && g.t != null && g.t >= C.t;
  if (!clear(s.vsBase) || !clear(s.vsMomentum) || !bothAbove(s.halves)) return false;
  const k = slope();
  return k != null && k >= C.slope[0] && k <= C.slope[1];
};
export function coinUnits(rows: readonly CoinRow[], arm: "A" | "B", h: number): Unit[][] {
  const by = new Map<string, Array<Unit & { coin: string }>>();
  for (const r of rows) {
    const f = r.f.find((x) => x.h === h), p = r.p[String(h)];
    if (!f || !(r.p0! > 0) || !(p! > 0)) continue;
    const v = by.get(r.day) ?? [];
    v.push({ coin: r.coin, up: p! > r.p0! ? 1 : 0, base: f.base, momentum: f.momentum, said: arm === "A" ? f.pA : f.pB });
    by.set(r.day, v);
  }
  return [...by].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v.sort((a, b) => (a.coin < b.coin ? -1 : 1)));
}
export function coinCells(rows: readonly CoinRow[]): CoinCell[] {
  const C = RULE.coins;
  return (["A", "B"] as const).flatMap((arm) => C.horizons.map((h): CoinCell => {
    const days = coinUnits(rows, arm, h), s = coinStats(days, h), slope = slopeOf(days.flat()), enough = days.length >= C.days;
    let passing = 0;
    if (enough) {
      const rand = mulberry32(C.seed + h);
      for (let k = 0; k < C.draws; k++) {
        const mixed = days.map((us) => { const said = us.map((u) => u.said); for (let i = said.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [said[i], said[j]] = [said[j]!, said[i]!]; } return us.map((u, i) => ({ ...u, said: said[i]! })); });
        if (coinOk(coinStats(mixed, h), () => slopeOf(mixed.flat()))) passing++;
      }
    }
    return { arm, h, rows: days.flat().length, days: days.length, ...s, slope, placeboPassing: passing, verdict: !enough ? FEW : passing > C.voidShare * C.draws ? "void" : coinOk(s, () => slope) ? YES : "no edge" };
  }));
}
/** From flat rows: p squared terms, runs of neighbours, and the slope by halving between bounds on the intercept-free score. */
export function coinAgain(rows: readonly CoinRow[], placebo: readonly number[]): CoinCell[] {
  const out: CoinCell[] = [];
  for (const arm of ["A", "B"] as const) for (const h of [1, 7, 30]) {
    const flat = rows.flatMap((r) => { const f = r.f.filter((x) => x.h === h)[0], z = r.p[h]; return f && r.p0 != null && r.p0 > 0 && z != null && z > 0 ? [{ d: r.day, up: z / r.p0 > 1 ? 1 : 0, b: f.base, m: f.momentum, s: arm === "A" ? f.pA : f.pB }] : []; });
    const sums = new Map<string, [number, number, number]>();
    for (const u of flat) { const g = sums.get(u.d) ?? [0, 0, 0]; g[0]++; g[1] += (u.b - u.s) * (u.b + u.s - 2 * u.up); g[2] += (u.m - u.s) * (u.m + u.s - 2 * u.up); sums.set(u.d, g); }
    const order = [...sums.keys()].sort().map((d) => sums.get(d)!), b = order.map((g) => g[1] / g[0]), m = order.map((g) => g[2] / g[0]), slope = slopeAgain(flat.map((u) => [u.s, u.up])), hv = halves(b), B = { mean: mean(b), t: nwAgain(b, h) }, M = { mean: mean(m), t: nwAgain(m, h) };
    const good = [B, M].every((g) => (g.mean ?? -1) > 0 && (g.t ?? -9) >= 2) && hv.every((x) => (x ?? -1) > 0) && slope != null && slope >= 0.5 && slope <= 1.5, pass = placebo[out.length] ?? 0;
    out.push({ arm, h, rows: flat.length, days: b.length, vsBase: B, halves: hv, vsMomentum: M, slope, placeboPassing: pass, verdict: b.length < 120 ? FEW : pass > 20 ? "void" : good ? YES : "no edge" });
  }
  return out;
}
/** The slope again: for each slope the intercept that balances the yeses is found by halving, then the slope whose score is nought. */
function slopeAgain(us: ReadonlyArray<readonly [number, number]>): number | null {
  if (!us.length) return null;
  const pts = new Map<number, [number, number]>();
  for (const [p, y] of us) { const x = Math.log(shown(p) / (1 - shown(p))), g = pts.get(x) ?? [0, 0]; g[0]++; g[1] += y; pts.set(x, g); }
  const g = [...pts].map(([x, [n, k]]) => ({ x, n, k })), sig = (z: number) => 1 / (1 + Math.exp(-z));
  const level = (k: number) => { let lo = -60, hi = 60; for (let i = 0; i < 60; i++) { const a = (lo + hi) / 2; if (g.reduce((s, q) => s + q.k - q.n * sig(a + k * q.x), 0) > 0) lo = a; else hi = a; } return (lo + hi) / 2; };
  const score = (k: number) => { const a = level(k); return g.reduce((s, q) => s + q.x * (q.k - q.n * sig(a + k * q.x)), 0); };
  let lo = -60, hi = 60;
  for (let i = 0; i < 50; i++) { const k = (lo + hi) / 2; if (score(k) > 0) lo = k; else hi = k; }
  return (lo + hi) / 2;
}
/** Described only: how often the middle 80 in 100 held the move, and the pinball miss against the frozen quantiles. */
export function coinRanges(rows: readonly CoinRow[], frozen: ReadonlyArray<{ h: number; quantBaseline: Record<string, number> }>) {
  return RULE.coins.horizons.map((h) => {
    const base = frozen.find((z) => z.h === h)?.quantBaseline, us = rows.flatMap((r) => { const f = r.f.find((x) => x.h === h), p = r.p[String(h)]; return f && f.q10 != null && f.q50 != null && f.q90 != null && r.p0! > 0 && p! > 0 && r.vol90! > 0 ? [{ move: Math.log(p! / r.p0!), q: [f.q10, f.q50, f.q90], s: r.vol90! * Math.sqrt(h) }] : []; });
    const miss = (of: (u: (typeof us)[number], i: number) => number) => mean(us.map((u) => mean(QUANT_TAUS.map((t, i) => pinball(t, u.move, of(u, i))))!));
    return { h, rows: us.length, inside: mean(us.map((u) => (u.move >= u.q[0]! && u.move <= u.q[2]! ? 1 : 0))), miss: miss((u, i) => u.q[i]!), baselineMiss: base ? miss((u, i) => (base[String(QUANT_TAUS[i])] ?? 0) * u.s) : null };
  });
}
