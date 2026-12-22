// formulas2 (formulas1 L2), the scorer of the descriptive read 2026-12-22-formulas2-crowd-gap-clustered: the same judged
// gaps combineTest (combine.ts, the scored rule, unchanged) averages, with a standard error clustered by event. Several
// rungs of one Kalshi event share one outcome, so they are not independent; combineTest's iid error treats them as if
// they were. CR1: sqrt(G / (G - 1) * sum over events of (sum of the event's gaps - n_g * mean)^2) / N.
export type GapCase = { gap: number; event: string };
export type ClusteredGap = { n: number; events: number; gap: number | null; iidSe: number | null; clusteredSe: number | null; tIid: number | null; tClustered: number | null };

export function clusteredGap(cases: readonly GapCase[]): ClusteredGap {
  const n = cases.length;
  const by = new Map<string, number[]>();
  for (const c of cases) by.set(c.event, [...(by.get(c.event) ?? []), c.gap]);
  const g = by.size;
  if (n < 2) return { n, events: g, gap: null, iidSe: null, clusteredSe: null, tIid: null, tClustered: null };
  const mean = cases.reduce((s, c) => s + c.gap, 0) / n;
  const iidSe = Math.sqrt(cases.reduce((s, c) => s + (c.gap - mean) ** 2, 0) / (n - 1) / n);
  let meat = 0;
  for (const xs of by.values()) meat += (xs.reduce((s, x) => s + x, 0) - xs.length * mean) ** 2;
  const clusteredSe = g > 1 ? Math.sqrt((g / (g - 1)) * meat) / n : null;
  return { n, events: g, gap: mean, iidSe, clusteredSe, tIid: iidSe > 0 ? mean / iidSe : null, tClustered: clusteredSe && clusteredSe > 0 ? mean / clusteredSe : null };
}
