// pipeline12 (brief item 2): why step=basis saw nothing, and the rule that replaces it. Pure; the store side is
// pipeline11/basis.server.ts.
// The census asked for one steady ratio over the WHOLE window (every day within 0.5% of the median). A split is a
// step: before its day the two stores differ by the factor, after it they agree. So a split inside the window gave two
// ratios (never steady), and a split before it gave 1.0 (nothing to see). At 14:01Z on 2026-12-22 it printed 0 stocks
// for every pair, where MIN, SENEB, SITM and EMBJ must show. Now each stock's days that are off 1 are grouped by ratio,
// and every group of at least `min` sessions is listed with its days, beside the recorded split it matches.
export const OFF = 0.002;
export const SAME = 0.005;

export type OffDay = { symbol: string; day: string; r: number };
export type Step = { symbol: string; ratio: number; sessions: number; from: string; to: string };

const med = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** Days on which two stores differ, grouped per stock into runs of one ratio (each within SAME of the group's first). */
export function stepsOf(rows: readonly OffDay[], min: number): Step[] {
  const by = new Map<string, OffDay[]>();
  for (const r of rows) if (r.r > 0 && Math.abs(Math.log(r.r)) > OFF) by.set(r.symbol, [...(by.get(r.symbol) ?? []), r]);
  const out: Step[] = [];
  for (const [symbol, list] of by) {
    const sorted = [...list].sort((a, b) => a.r - b.r);
    let g: OffDay[] = [];
    const flush = () => {
      if (g.length >= min) {
        const days = g.map((x) => x.day).sort();
        out.push({ symbol, ratio: Math.round(med(g.map((x) => x.r)) * 1e5) / 1e5, sessions: g.length, from: days[0], to: days[days.length - 1] });
      }
      g = [];
    };
    for (const r of sorted) {
      if (g.length && Math.abs(Math.log(r.r / g[0].r)) > SAME) flush();
      g.push(r);
    }
    flush();
  }
  return out.sort((a, b) => Math.abs(Math.log(b.ratio)) - Math.abs(Math.log(a.ratio)) || (a.symbol < b.symbol ? -1 : 1));
}

export type Recorded = { symbol: string; day: string; factor: number; list: string };

/** A recorded split is seen by a pair when a group of that stock's has its factor or its inverse (within 1%), on days before the split. */
export function seenBy(split: Recorded, steps: readonly Step[]): Step | null {
  return steps.find((s) => s.symbol === split.symbol && s.from < split.day && [split.factor, 1 / split.factor].some((f) => Math.abs(Math.log(s.ratio / f)) <= 0.01)) ?? null;
}
