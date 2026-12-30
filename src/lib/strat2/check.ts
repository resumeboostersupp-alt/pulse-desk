// strat2: the check of the bond lines against real funds, as fixed in research/strat2/line-rules.md. Pure.
import type { Length, Lines } from "./line.ts";

export type Chart = ReadonlyArray<readonly [day: string, close: number]>;
const mean = (x: readonly number[]) => x.reduce((a, b) => a + b, 0) / x.length;
export function pairStat(line: readonly number[], fund: readonly number[]): { corr: number; slope: number } {
  const a = mean(line), b = mean(fund); let xy = 0, xx = 0, yy = 0;
  line.forEach((x, i) => { xy += (x - a) * (fund[i] - b); xx += (x - a) ** 2; yy += (fund[i] - b) ** 2; });
  return { corr: xy / Math.sqrt(xx * yy), slope: xy / xx };
}
/** The gain of an equal mix from day i to day j; a part whose line is broken on the way drops out if `may`, else none. */
export type Mix = { must: Length | "long"; with?: Length; may?: boolean };
export function gainBetween(l: Lines, n: Length | "long", i: number, j: number): number | null {
  let g = 1;
  for (let k = i + 1; k <= j; k++) { const x = l.gain[n][k]; if (x === null) return null; g *= 1 + x; }
  return g - 1;
}
export function mixBetween(l: Lines, m: Mix, i: number, j: number): number | null {
  const a = gainBetween(l, m.must, i, j), b = m.with === undefined ? null : gainBetween(l, m.with, i, j);
  if (a === null || (m.with !== undefined && b === null && !m.may)) return null;
  return b === null ? a : (a + b) / 2;
}
export type Pair = { month: string; line: number; fund: number };
/** Gains between neighbouring points of a list of [month label, place in the line, fund value]. */
const pairs = (l: Lines, m: Mix, at: ReadonlyArray<readonly [string, number, number]>, from: string, to: string): Pair[] => at.slice(1).flatMap(([month, j, v], k) => {
  if (month < from || month > to) return [];
  const x = mixBetween(l, m, at[k][1], j);
  return x === null ? [] : [{ month, line: x, fund: v / at[k][2] - 1 }];
});
const both = (l: Lines, chart: Chart) => { const at = new Map(l.days.map((d, i) => [d, i])); return chart.flatMap(([d, v]) => { const i = at.get(d); return i === undefined ? [] : [[d.slice(0, 7), i, v] as const]; }); };
export const daily = (l: Lines, m: Mix, chart: Chart, from: string, to: string) => pairs(l, m, both(l, chart), from, to);
export const monthly = (l: Lines, m: Mix, chart: Chart, from: string, to: string) => pairs(l, m, both(l, chart).filter((x, i, a) => a[i + 1]?.[0] !== x[0]), from, to);
/** A chart with one value a month and no day: the line runs from its last day of the month before to its last of the month. */
export function byMonth(l: Lines, m: Mix, chart: Chart, from: string, to: string): Pair[] {
  const last = new Map(l.days.map((d, i) => [d.slice(0, 7), i]));
  return pairs(l, m, chart.flatMap(([d, v]) => { const i = last.get(d.slice(0, 7)); return i === undefined ? [] : [[d.slice(0, 7), i, v] as const]; }), from, to);
}
export const gap = (p: readonly Pair[], fee: number) => 1200 * mean(p.map((x) => x.fund - x.line)) + fee;
export function against(p: readonly Pair[], fee: number, cut = "2014-09") {
  const of = (q: readonly Pair[]) => pairStat(q.map((x) => x.line), q.map((x) => x.fund)), w = of(p), h = [p.filter((x) => x.month <= cut), p.filter((x) => x.month > cut)].map(of);
  return { months: p.length, corr: w.corr, corrHalves: h.map((x) => x.corr), slope: w.slope, slopeHalves: h.map((x) => x.slope), gap: gap(p, fee) };
}
export function inStep(p: readonly Pair[]) {
  const l = p.map((x) => x.line), f = p.map((x) => x.fund), c = (x: number[], y: number[]) => pairStat(x, y).corr;
  return { days: p.length, same: c(l, f), earlier: c(l.slice(0, -1), f.slice(1)), later: c(l.slice(1), f.slice(0, -1)) };
}
export type Fund = ReturnType<typeof against>; export type Step = ReturnType<typeof inStep>;
export type Check = { funds: Record<"SHY" | "VFITX" | "IEF" | "TLT", Fund>; tltDaily: Step; cash: { months: number; gap: number }; before: { vustx: { months: number; corr: number; gap: number } & Step; goyal: { months: number; corr: number; gap: number }; vfitx: { months: number; corr: number; gap: number } }; yields: Record<string, { both: number; same: number }> };

const highest = (s: Step, bar: number) => s.same >= bar && s.same > s.earlier && s.same > s.later;
/** Every bar of the page, in its numbers. */
export function barsOf(c: Check) {
  const out: Array<{ point: number; what: string; ok: boolean }> = [];
  for (const [f, x] of Object.entries(c.funds)) {
    out.push({ point: 1, what: f, ok: x.corr >= 0.95 && x.corrHalves.every((h) => h >= 0.93) });
    out.push({ point: 2, what: f, ok: [x.slope, ...x.slopeHalves].every((s) => s >= 0.8 && s <= 1.2) });
    out.push({ point: 3, what: f, ok: Math.abs(x.gap) <= (f === "TLT" ? 1 : 0.5) });
  }
  out.push({ point: 4, what: "TLT by day", ok: highest(c.tltDaily, 0.85) }, { point: 5, what: "bills", ok: Math.abs(c.cash.gap) <= 0.25 });
  const v = c.before.vustx, g = c.before.goyal, m = c.before.vfitx;
  out.push({ point: 6, what: "VUSTX", ok: v.corr >= 0.95 && Math.abs(v.gap) <= 1 && highest(v, 0.8) }, { point: 7, what: "long bond 1962 to 1986", ok: g.corr >= 0.9 && Math.abs(g.gap) <= 1 }, { point: 8, what: "VFITX to 2002", ok: m.corr >= 0.95 && Math.abs(m.gap) <= 0.75 });
  for (const [n, x] of Object.entries(c.yields)) out.push({ point: 9, what: `${n}-year yields`, ok: x.same / x.both >= 0.99 });
  return out;
}
