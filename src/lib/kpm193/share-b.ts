// kpm193: the second program for w, written apart from the words of the entry. It weighs each bet by one over the number of bets of
// its unit, solves for w, and gets the error by leaving nothing to sums per unit: pairs of bets of one day are multiplied out.
// Slow on purpose. Pure; the test and the judge set it beside share.ts.
import type { ShareRow } from "./share.ts";

export function shareB(rows: readonly ShareRow[]): { w: number | null; se: number | null; units: number; days: number } {
  const count: Record<string, number> = {};
  for (const r of rows) count[r.unit] = (count[r.unit] ?? 0) + 1;
  const z = rows.map((r) => (r.p - r.early) / count[r.unit]), x = rows.map((r) => r.p - r.late), y = rows.map((r) => Number(r.yes) - r.late);
  let zx = 0, zy = 0;
  for (let i = 0; i < rows.length; i++) { zx += z[i] * x[i]; zy += z[i] * y[i]; }
  const days: Record<string, number[]> = {};
  rows.forEach((r, i) => (days[r.day] ??= []).push(i));
  const g = Object.keys(days).length, units = Object.keys(count).length;
  if (!(zx > 0)) return { w: null, se: null, units, days: g };
  const w = zy / zx, left = rows.map((_, i) => z[i] * (y[i] - w * x[i]));
  let meat = 0;
  for (const list of Object.values(days)) for (const i of list) for (const j of list) meat += left[i] * left[j];
  return { w, se: g < 2 || !(meat > 0) ? null : Math.sqrt((meat * g) / (g - 1)) / zx, units, days: g };
}
