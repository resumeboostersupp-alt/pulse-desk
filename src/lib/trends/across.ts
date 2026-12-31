// earn6: whether an industry's companies move the same way, set against how many have filed (register
// 2026-12-30-earn6-company-trends, "across"). Filing season is not a trend: on a given day only filed reports count, and
// an industry is left out until half of the companies expected have filed. The first rule let half through by luck, so a
// page needs the stricter one of "earn6-industry-rule-stricter" as well. Pure.
import { shuffled, type Known, type Way } from "./rule.ts";

export const ACROSS = Object.freeze({ back: 45, least: 10, share: 0.5, net: 0.3, beyond: 0.2, errors: 3, asOf: 75, early: 45, late: 150, lots: 200 });
const EPS = 1e-9;
/** The calendar quarter that holds the day 45 days before the period end, as "2026Q3". */
export function quarterOf(end: string): string {
  const d = new Date(Date.parse(end) - ACROSS.back * 86_400_000);
  return `${d.getUTCFullYear()}Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
}
export const quarterEnd = (q: string): string => new Date(Date.UTC(Number(q.slice(0, 4)), 3 * Number(q[5]), 0)).toISOString().slice(0, 10);
export const quarterBefore = (q: string): string => (q[5] === "1" ? `${Number(q.slice(0, 4)) - 1}Q4` : `${q.slice(0, 4)}Q${Number(q[5]) - 1}`);
export const addDays = (day: string, n: number): string => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

/** One company in one quarter: which way its reading moved over two quarters (0: level, null: not known), and when it was filed. */
export type Step = { id: string; industry: string | null; quarter: string; way: -1 | 0 | 1 | null; day: string; dayOfThree: string };
export function stepsOf(id: string, industry: string | null, runs: ReadonlyArray<readonly Known[]>, move: number): Step[] {
  return runs.flatMap((run) => run.map((p, t) => {
    const d = t >= 2 ? p.x - run[t - 2].x : null;
    return { id, industry, quarter: quarterOf(p.end), way: d == null ? null : d >= move / 2 - EPS ? 1 : d <= -move / 2 + EPS ? -1 : 0, day: p.day, dayOfThree: t >= 2 ? [p.day, run[t - 1].day, run[t - 2].day].sort()[2] : p.day } as Step;
  }));
}
export type Row = { industry: string; quarter: string; filed: number; expected: number; up: number; down: number; net: number; rest: number; /** Standard errors from all companies filed (a draw without replacement). */ z: number; /** Passes the rule for a page. */ way: Way | null; /** Passes the first, looser rule: kept for the count only. */ loose: boolean };
/** Every industry's row for one quarter as of one day; `way` is null where the rule for showing it is not met. */
export function acrossAt(steps: readonly Step[], quarter: string, asOf: string): Row[] {
  const before = quarterBefore(quarter), now = steps.filter((s) => s.quarter === quarter && s.industry && s.way != null && s.dayOfThree <= asOf);
  const expected = new Map<string, Set<string>>();
  for (const s of steps) if (s.quarter === before && s.industry && s.day <= asOf) { if (!expected.has(s.industry)) expected.set(s.industry, new Set()); expected.get(s.industry)!.add(s.id); }
  return table(now, (i) => expected.get(i)?.size ?? 0, quarter);
}
function table(now: readonly Step[], expectedOf: (industry: string) => number, quarter: string, deal?: ReadonlyArray<string | null>): Row[] {
  const by = new Map<string, { n: number; up: number; down: number }>(), all = { n: 0, up: 0, down: 0 };
  now.forEach((s, i) => {
    const name = (deal ? deal[i] : s.industry)!, g = by.get(name) ?? { n: 0, up: 0, down: 0 };
    by.set(name, g);
    for (const k of [g, all]) { k.n++; if (s.way === 1) k.up++; if (s.way === -1) k.down++; }
  });
  const mean = (all.up - all.down) / (all.n || 1), spread = (all.up + all.down) / (all.n || 1) - mean * mean;
  return [...by].map(([industry, g]) => {
    const others = all.n - g.n, net = (g.up - g.down) / g.n, rest = others ? (all.up - g.up - (all.down - g.down)) / others : 0, expected = expectedOf(industry), s = Math.sign(net);
    const shown = g.n >= ACROSS.least && g.n >= ACROSS.share * expected - EPS && Math.abs(net) >= ACROSS.net - EPS && s * (net - rest) >= ACROSS.beyond - EPS && others > 0;
    const error = Math.sqrt((spread / g.n) * (others / Math.max(1, all.n - 1))), z = error > 0 ? (net - mean) / error : 0;
    return { industry, quarter, filed: g.n, expected, up: g.up, down: g.down, net, rest, z, way: shown && s * z >= ACROSS.errors - EPS ? (s > 0 ? "up" : "down") : null, loose: shown } as Row;
  }).sort((a, b) => (a.industry < b.industry ? -1 : 1));
}
/** How many industries pass when the industries are dealt out by lot among the companies filed (the mean over the lots). */
export function byLot(steps: readonly Step[], quarter: string, asOf: string, rand: () => number, lots: number = ACROSS.lots): { strict: number; loose: number } {
  const now = steps.filter((s) => s.quarter === quarter && s.industry && s.way != null && s.dayOfThree <= asOf), names = now.map((s) => s.industry);
  const real = new Map(acrossAt(steps, quarter, asOf).map((r) => [r.industry, r.expected]));
  let strict = 0, loose = 0;
  for (let k = 0; k < lots; k++) for (const r of table(now, (i) => real.get(i) ?? 0, quarter, shuffled(names, rand))) { if (r.way) strict++; if (r.loose) loose++; }
  return { strict: strict / lots, loose: loose / lots };
}
/** The first of the unbroken line of quarters, ending at `quarter`, that pass the same way. Each quarter is read `asOf` days after its end; none in a held-back year. */
export function sinceWhen(rowIn: (quarter: string) => Row | null, quarter: string, way: Way, open: (quarter: string) => boolean): string {
  let first = quarter;
  for (let q = quarterBefore(quarter); open(q) && rowIn(q)?.way === way; q = quarterBefore(q)) first = q;
  return first;
}
/** The newest quarter for which at least half of all expected companies have filed by that day. */
export function newestQuarter(steps: readonly Step[], asOf: string): string | null {
  for (let q = quarterOf(asOf), k = 0; k < 6; q = quarterBefore(q), k++) {
    const b = quarterBefore(q), was = new Set(steps.filter((s) => s.quarter === b && s.day <= asOf).map((s) => s.id)), has = new Set(steps.filter((s) => s.quarter === q && s.day <= asOf).map((s) => s.id));
    if (was.size && has.size >= ACROSS.share * was.size) return q;
  }
  return null;
}
