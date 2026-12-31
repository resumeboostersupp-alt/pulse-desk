// kpm180: what a test with several looks can really find. kpm179 worked with 2.9 for the correction over the whole register; the
// real figure on 31 December 2026 was 3.66, and it grows with the register. It also asks for the p of the WHOLE way of looking, so a
// first look that spends more level than the correction leaves makes every later look unable to pass. This file works both out, so
// that a new entry is planned with them (look-power.test.ts asks it of every new entry). Pure; no clock, no price, no result.
//
// IMPORTS: relative ".ts" paths, so the node test runs this file.
import { bhOfFirst } from "../algo7/looks.ts";
import { boundaries, normCdf, normInv, sequentialP, type SequentialDesign } from "../bp7/sequential.ts";

/** The largest p a new single result may have to stay under 0.05 after the correction, given the p of every other cell. */
export function registerP(others: readonly number[]): number {
  let lo = 0, hi = 0.05;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (bhOfFirst([mid, ...others]) <= 0.05) lo = mid; else hi = mid;
  }
  return lo;
}
export const zOf = (p: number) => normInv(1 - p);

/** `perDay`: graded cases a day. `tie`: luck shared by two cases of one day, 0 to 1. `spread`: of one case's result, in dollars. */
export type Plan = { from: string; perDay: number; tie: number; spread: number; /** days from the bet to its grading */ lagDays?: number };
export type LookRow = { date: string; rows: number; /** the entry's own bound */ bound: number | null; /** z it needs with the correction on top; null: it cannot pass, or is short of its rows */ needs: number | null; /** smallest true gain a case found 8 times in 10 at this look alone, in cents */ cents: number | null; why?: string };

const DAY = 86_400_000, POWER80 = 0.8416;
/** One line a look: what it needs and what it can find, when rows come as planned. `p`: registerP of today's register. */
export function lookPower(d: SequentialDesign, plan: Plan, p: number): LookRow[] {
  const ts: number[] = [], out: LookRow[] = [];
  for (const [i, c] of d.checkpoints.entries()) {
    const last = i === d.checkpoints.length - 1;
    const days = Math.max(0, (Date.parse(c.date) - Date.parse(plan.from)) / DAY - (plan.lagDays ?? 1)), rows = Math.round(days * plan.perDay);
    if (rows < d.minRows || (!last && c.rows != null && rows < c.rows)) { out.push({ date: c.date, rows, bound: null, needs: null, cents: null, why: "short of its rows on that day" }); continue; }
    const t = last ? 1 : Math.min(1, rows / d.plannedRows);
    if (t <= (ts.at(-1) ?? 0)) { out.push({ date: c.date, rows, bound: null, needs: null, cents: null, why: "the planned rows were all in before this look: its level is spent" }); continue; }
    ts.push(t);
    const { bounds } = boundaries(ts, d.alpha, d.spending), k = ts.length - 1, bound = bounds[k], at = (z: number) => sequentialP(ts, bounds, k, z);
    if (at(12) > p) { out.push({ date: c.date, rows, bound, needs: null, cents: null, why: "the looks before it have spent more than the correction leaves: it cannot pass" }); continue; }
    let lo = bound, hi = 12;
    if (at(bound) > p) for (let n = 0; n < 40; n++) { const mid = (lo + hi) / 2; if (at(mid) > p) lo = mid; else hi = mid; }
    else hi = bound;
    const error = (plan.spread * Math.sqrt(1 + Math.max(0, plan.perDay - 1) * plan.tie)) / Math.sqrt(rows);
    out.push({ date: c.date, rows, bound, needs: hi, cents: 100 * (hi + POWER80) * error });
  }
  return out;
}
/**
 * The most rows a first look may hold so that a later look can still pass: it may spend at most half of what the correction leaves.
 * A plan is safe when the rows expected by the first day, taken generously (half as many again), stay under it.
 */
export function firstLookCeiling(d: SequentialDesign, p: number): number {
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2, spent = 1 - normCdf(boundaries([mid], d.alpha, d.spending).bounds[0]);
    if (spent > p / 2) hi = mid; else lo = mid;
  }
  return Math.floor(lo * d.plannedRows);
}
