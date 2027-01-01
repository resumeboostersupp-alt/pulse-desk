// audit38: the two programs behind the judge of 2026-12-08-s4-nbm-percentiles: do the weather blend's own 10th, 50th and
// 90th percentile give better chances for the day's high than a bell curve round its single figure? Pure: no store, no
// clock. How the entry's words are read where they leave room is in research/audit38/audit.md, section 2.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { studentUpper } from "../algo1/scan.ts";
import { dayRead, type DayValue } from "../algo11/cells.ts";
import { bhOfFirst } from "../algo7/looks.ts";
import { derange, hold, logLoss, placebo, PLACEBO } from "../algo12/cells.ts";
import { mulberry32 } from "../breakout-stats.ts";

export const PCT = {
  id: "2026-12-08-s4-nbm-percentiles", on: "2027-06-30",
  /** the last day whose official report can be in hand on the morning of the look */ through: "2027-06-27",
  half: 300, t: 2, family: 6, q: 0.1, seed: 20261208,
} as const;
/** The entry's own family of six; a test not scored when this one is counts as p = 1. */
export const SIBLINGS = ["2026-12-08-s4-weather-observed-in-reference", "2026-12-08-s4-extra-forecasts", "2026-12-08-s4-eia-retail-gasoline", "2026-12-08-s4-global-temperature", "2026-12-08-s4-cfb-reference"] as const;
/** Whole degrees, both ends in; null = no such end. */
export type Range = { lo: number | null; hi: number | null };
export type Three = readonly [p10: number, p50: number, p90: number];
export type Case = { station: string; day: string; p: Three; base: { f: number; sd: number; hour: number }; ranges: readonly Range[]; reading: number; /** our own forecast as the page moves it by its recent miss */ own: { f: number; sd: number } | null };

// ---------------------------------------------------------------- the ranges of a day, from the exchange's own names
/**
 * All ranges of one day from the names of its questions ("...-B45.5" is 45 to 46 degrees, "...-T48" an open end). Null
 * unless both open ends are there and touch the rest; one range missing between two others is filled in, since ranges
 * touch. It never depends on what the day's reading was.
 */
export function ladderOf(ids: Iterable<string>): Range[] | null {
  const mid = new Map<number, number>(), ends = new Set<number>();
  for (const id of ids) {
    const m = /-([BT])(-?\d+(?:\.\d+)?)$/.exec(id), n = Number(m?.[2]);
    if (!m) return null;
    if (m[1] === "T") ends.add(n); else if (Number.isInteger(n)) return null; else mid.set(Math.floor(n), Math.ceil(n));
  }
  const floors = [...mid.keys()].sort((a, b) => a - b);
  if (!floors.length || ends.size !== 2) return null;
  const out: Range[] = [];
  for (const [i, lo] of floors.entries()) {
    const before = i ? mid.get(floors[i - 1]!)! + 1 : lo;
    if (lo !== before) { if (lo - before !== 2) return null; out.push({ lo: before, hi: lo - 1 }); }
    out.push({ lo, hi: mid.get(lo)! });
  }
  const first = out[0]!.lo!, last = out.at(-1)!.hi!, [low, high] = [...ends].sort((a, b) => a - b) as [number, number];
  // "Less than 41" and "40 or below" are the same range; so are "greater than 48" and "49 or above".
  if (!(low === first || low === first - 1) || !(high === last || high === last + 1)) return null;
  return [{ lo: null, hi: first - 1 }, ...out, { lo: last + 1, hi: null }];
}

// ---------------------------------------------------------------- program one
/** The bell curve's share below z, by its series: right to about fourteen places for |z| under 7. */
export function bell(z: number): number {
  if (z <= -7) return 0;
  if (z >= 7) return 1;
  let term = z, sum = z;
  for (let k = 3; Math.abs(term) > 1e-17 && k < 400; k += 2) { term *= (z * z) / k; sum += term; }
  return 0.5 + (sum * Math.exp((-z * z) / 2)) / Math.sqrt(2 * Math.PI);
}
const Z90 = 1.2815515655446004;
/** Below p10 and above p90 a bell curve round the median that goes through that percentile; straight lines between. */
export function below(p: Three, x: number): number {
  const [a, m, b] = p;
  if (x < a) return bell((Z90 * (x - m)) / (m - a));
  if (x > b) return bell((Z90 * (x - m)) / (b - m));
  if (x < m) return 0.1 + (0.4 * (x - a)) / (m - a);
  return b === m ? 0.9 : 0.5 + (0.4 * (x - m)) / (b - m);
}
type Under = (x: number) => number;
/** A reading is a whole degree, so a range reaches half a degree past its ends. */
const chance = (F: Under, r: Range) => (r.hi == null ? 1 : F(r.hi + 0.5)) - (r.lo == null ? 0 : F(r.lo - 0.5));
const holds = (r: Range, t: number): 0 | 1 => ((r.lo == null || t >= r.lo) && (r.hi == null || t <= r.hi) ? 1 : 0);
const curve = (c: { f: number; sd: number }): Under => (x) => bell((x - c.f) / c.sd);
const loss = (c: Case, F: Under) => c.ranges.reduce((s, r) => s + logLoss(chance(F, r), holds(r, c.reading)), 0);
/** Above 0: the percentiles were closer, summed over the day's ranges. */
export const gainOf = (c: Case, p: Three = c.p) => loss(c, curve(c.base)) - loss(c, (x) => below(p, x));
/** Another station's spread of percentiles round this one's median. */
export const moved = (own: Three, other: Three): Three => [other[0] - other[1] + own[1], own[1], other[2] - other[1] + own[1]];

export type Half = { rows: number; mean: number | null; t: number | null };
export type Read = { rows: number; days: number; mean: number | null; t: number | null; halves: [Half, Half]; p: number | null; adjusted: number | null; placebo: { share: Array<number | null>; void: boolean }; verdict: "PASSES" | "DID NOT PASS" | "TOO FEW TO TELL" | "VOID" };
const byDate = (cases: readonly Case[]) => { const m = new Map<string, Case[]>(); for (const c of cases) m.set(c.day, [...(m.get(c.day) ?? []), c]); return [...m].sort(([a], [b]) => (a < b ? -1 : 1)); };
/** Cases in one fixed order, so that both programs deal the same shuffles. */
export const inOrder = (cases: readonly Case[]) => [...cases].sort((a, b) => (a.day + a.station < b.day + b.station ? -1 : 1));

/** `others`: the p of each of the family's five other tests, 1 for one not scored. */
export function percentileRead(all: readonly Case[], others: readonly number[]): Read {
  const cases = inOrder(all), dates = byDate(cases), cut = Math.floor(dates.length / 2), values = (cs: readonly Case[]): DayValue[] => cs.map((c) => ({ day: c.day, d: gainOf(c) }));
  const whole = dayRead(values(cases)), halves = [dates.slice(0, cut), dates.slice(cut)].map((ds) => dayRead(values(ds.flatMap(([, cs]) => cs)))).map((h): Half => ({ rows: h.rows, mean: h.mean, t: h.t })) as [Half, Half];
  const p = whole.t == null ? null : Math.min(1, 2 * studentUpper(Math.abs(whole.t), whole.days - 1)), adjusted = p == null ? null : bhOfFirst([p, ...others]);
  const swapped = placebo(dates.map(([day, cs]) => ({ day, n: cs.length })), (i, order) => dates[i]![1].map((c, k) => gainOf(c, moved(c.p, dates[i]![1][order[k]!]!.p))), PCT.seed);
  const enough = halves.every((h) => h.rows >= PCT.half), bars = halves.every((h) => h.mean != null && h.mean > 0 && h.t != null && h.t >= PCT.t) && adjusted != null && adjusted <= PCT.q;
  return { rows: whole.rows, days: whole.days, mean: whole.mean, t: whole.t, halves, p, adjusted, placebo: { share: swapped.share, void: swapped.void }, verdict: !enough ? "TOO FEW TO TELL" : swapped.void ? "VOID" : bars ? "PASSES" : "DID NOT PASS" };
}

// ---------------------------------------------------------------- program two: the same figures by other sums
/** The bell curve's share below z by adding up its density (Simpson). */
function bellAgain(z: number): number {
  const a = Math.min(Math.abs(z), 9), n = 400, h = a / n, f = (x: number) => Math.exp((-x * x) / 2);
  let s = f(0) + f(a);
  for (let i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * f(i * h);
  const part = (s * h) / 3 / Math.sqrt(2 * Math.PI);
  return z >= 0 ? 0.5 + part : 0.5 - part;
}
/** Student's upper tail, two-sided, by adding up cos^(df - 1). */
function tailsAgain(t: number, df: number): number {
  const n = 20_000, sum = (from: number, to: number) => { const h = (to - from) / n, f = (x: number) => Math.cos(x) ** (df - 1); let s = f(from) + f(to); for (let i = 1; i < n; i++) s += (i % 2 ? 4 : 2) * f(from + i * h); return (s * h) / 3; };
  return Math.min(1, sum(Math.atan(Math.abs(t) / Math.sqrt(df)), Math.PI / 2) / sum(0, Math.PI / 2));
}
/** The chance of each range as pieces of the curve that fall inside it, never as a difference of two shares. */
function piecesAgain([a, m, b]: Three, r: Range): number {
  const lo = r.lo == null ? -Infinity : r.lo - 0.5, hi = r.hi == null ? Infinity : r.hi + 0.5, flat = (from: number, to: number) => (to === from ? (from > lo && from < hi ? 0.4 : 0) : (0.4 * Math.max(0, Math.min(hi, to) - Math.max(lo, from))) / (to - from));
  const tail = (from: number, to: number, w: number) => { // outside its percentile, in units of w away from the median
    const near = Math.max(from, w), far = Math.max(to, w);
    if (w === 0) return from <= 0 && to > 0 ? 0.1 : 0;
    return bellAgain((-Z90 * near) / w) - (far === Infinity ? 0 : bellAgain((-Z90 * far) / w));
  };
  return flat(a, m) + flat(m, b) + tail(hi === Infinity ? 0 : Math.max(0, m - hi), m - lo, m - a) + tail(lo === -Infinity ? 0 : Math.max(0, lo - m), hi - m, b - m);
}
function meanAndT(groups: ReadonlyArray<readonly number[]>): { n: number; mean: number | null; t: number | null } {
  let n = 0, sum = 0;
  for (const g of groups) for (const x of g) { n++; sum += x; }
  if (!n) return { n, mean: null, t: null };
  // The squared day totals about the mean, multiplied out.
  let sq = 0, cross = 0, size = 0;
  for (const g of groups) { const s = g.reduce((a, x) => a + x, 0); sq += s * s; cross += s * g.length; size += g.length ** 2; }
  const m = sum / n, v = ((sq - 2 * m * cross + m * m * size) * groups.length) / (groups.length - 1);
  return { n, mean: m, t: groups.length > 1 && v > 0 ? sum / Math.sqrt(v) : null };
}
export function percentileAgain(all: readonly Case[], others: readonly number[]): Read {
  const cases = inOrder(all), days = [...new Set(cases.map((c) => c.day))], of = days.map((d) => cases.filter((c) => c.day === d)), cut = Math.floor(days.length / 2);
  const cost = (ps: readonly number[], c: Case) => { const at = c.ranges.findIndex((r) => c.reading >= (r.lo ?? -Infinity) && c.reading <= (r.hi ?? Infinity)); return -ps.reduce((s, p, i) => s + Math.log(i === at ? hold(p) : 1 - hold(p)), 0); };
  const bellRange = (c: Case, r: Range) => { const [u, v] = [r.lo == null ? -9 : (r.lo - 0.5 - c.base.f) / c.base.sd, r.hi == null ? 9 : (r.hi + 0.5 - c.base.f) / c.base.sd]; return v <= 0 || u < 0 ? bellAgain(v) - bellAgain(u) : bellAgain(-u) - bellAgain(-v); };
  const plain = new Map(cases.map((c) => [c, cost(c.ranges.map((r) => bellRange(c, r)), c)])), gain = (c: Case, p: Three) => plain.get(c)! - cost(c.ranges.map((r) => piecesAgain(p, r)), c);
  const own = of.map((cs) => cs.map((c) => gain(c, c.p))), halves = [own.slice(0, cut), own.slice(cut)].map(meanAndT).map((h): Half => ({ rows: h.n, mean: h.mean, t: h.t })) as [Half, Half], total = meanAndT(own);
  // Every station's percentiles set round every other's median, worked out once; the shuffles then only pick.
  const use = of.filter((cs) => cs.length >= 2), grid = use.map((cs) => cs.map((c) => cs.map((o) => gain(c, [o.p[0] + c.p[1] - o.p[1], c.p[1], o.p[2] + c.p[1] - o.p[1]])))), mid = Math.floor(use.length / 2), rnd = mulberry32(PCT.seed), far = [0, 0];
  if (mid >= 2) for (let k = 0; k < PLACEBO.draws; k++) for (const h of [0, 1]) {
    const part = h ? grid.slice(mid) : grid.slice(0, mid), t = meanAndT(part.map((g) => { const order = derange(g.length, rnd)!; return g.map((row, i) => row[order[i]!]!); })).t;
    if (t != null && Math.abs(t) > PLACEBO.t) far[h]!++;
  }
  const share = mid < 2 ? [null, null] : far.map((x) => x / PLACEBO.draws), empty = share.some((s) => s != null && s > PLACEBO.share);
  const p = total.t == null ? null : tailsAgain(total.t, days.length - 1), ps = [p ?? 1, ...others], adjusted = p == null ? null : Math.min(1, ...ps.filter((x) => x >= p).map((x) => (x * ps.length) / ps.filter((y) => y <= x).length));
  const few = Math.min(...halves.map((h) => h.rows)) < PCT.half, good = halves.filter((h) => (h.mean ?? 0) > 0 && (h.t ?? 0) >= PCT.t).length === 2 && (adjusted ?? 1) <= PCT.q;
  return { rows: total.n, days: days.length, mean: total.mean, t: total.t, halves, p, adjusted, placebo: { share, void: empty }, verdict: few ? "TOO FEW TO TELL" : empty ? "VOID" : good ? "PASSES" : "DID NOT PASS" };
}

// ---------------------------------------------------------------- printed beside it, with no verdict
const brief = (xs: readonly DayValue[]) => { const c = dayRead(xs); return { stationDays: c.rows, days: c.days, mean: c.mean, t: c.t }; };
const group = <V>(cases: readonly Case[], of: (c: Case) => string, make: (cs: Case[]) => V): Record<string, V> => Object.fromEntries([...new Set(cases.map(of))].sort().map((k) => [k, make(cases.filter((c) => of(c) === k))]));
export function percentileAlso(cases: readonly Case[]) {
  const gains = (cs: readonly Case[]) => brief(cs.map((c) => ({ day: c.day, d: gainOf(c) }))), own = cases.filter((c) => c.own != null), hour = (c: Case) => `${c.base.hour} UTC`;
  return {
    only13UTC: gains(cases.filter((c) => c.base.hour === 13)), byHour: group(cases, hour, (cs) => cs.length), byStation: group(cases, (c) => c.station, gains),
    settledRangeAlone: brief(cases.map((c) => { const r = c.ranges.filter((x) => holds(x, c.reading)); return { day: c.day, d: r.reduce((s, x) => s + logLoss(chance(curve(c.base), x), 1) - logLoss(chance((y) => below(c.p, y), x), 1), 0) }; })),
    band: { aim: 0.8, inside: cases.length ? cases.filter((c) => c.reading >= c.p[0] && c.reading <= c.p[2]).length / cases.length : null, below: cases.filter((c) => c.reading < c.p[0]).length, above: cases.filter((c) => c.reading > c.p[2]).length },
    againstOurOwnForecast: brief(own.map((c) => ({ day: c.day, d: loss(c, curve(c.own!)) - loss(c, (x) => below(c.p, x)) }))),
    chicagoMidwayAlone: gains(cases.filter((c) => c.station === "KMDW")), withoutChicagoMidway: gains(cases.filter((c) => c.station !== "KMDW")),
  };
}
