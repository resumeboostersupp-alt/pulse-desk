// pipeline7 (brief: "a nightly end-to-end check: for N sampled figures per tab, recompute from stored rows and compare
// with the route"). Pure: which rows are sampled and how each figure is worked out again from the stored rows, by a
// separate rule from the page's own code. pages.server.ts asks each tab's own loader (the function the page calls) and
// the stores; the results join the nightly reconciliation (kinds "page-*"), so they show on Data status and open one
// issue per kind newly apart. Reads stored rows only.
import { previousSession } from "../nyse-calendar.ts";
import type { Copy, Subject } from "../reconcile/reconcile.ts";

/** Figures sampled a tab a night. */
export const PER_TAB = 25;

/**
 * N of the rows, spread over the whole list with a start that moves a step each day, so over some days every part of a
 * tab's list is checked. `seed`: the day (YYYY-MM-DD).
 */
export function sampleRows<T>(rows: readonly T[], n: number, seed: string): T[] {
  if (rows.length <= n) return [...rows];
  const step = rows.length / n;
  const start = (Math.floor(Date.parse(`${seed}T00:00:00Z`) / 86_400_000) * 0.618034) % step;
  return Array.from({ length: n }, (_, i) => rows[Math.min(rows.length - 1, Math.floor(start + i * step))]);
}

/** The stored daily closes of one stock, on today's basis (close * adj_factor), by day. */
export type CloseMap = ReadonlyMap<string, number>;

/** The day move of `day` from the stored closes: only when the session right before it is stored (never over a gap). */
export function dayMove(closes: CloseMap, day: string): number | null {
  const c = closes.get(day);
  const p = closes.get(previousSession(day));
  return c != null && p != null && p > 0 ? c / p - 1 : null;
}
/** The move over `n` sessions, only when the close exactly n sessions back is stored. */
export function sessionMove(closes: CloseMap, day: string, n: number): number | null {
  let d = day;
  for (let k = 0; k < n; k++) d = previousSession(d);
  const c = closes.get(day);
  const p = closes.get(d);
  return c != null && p != null && p > 0 ? c / p - 1 : null;
}

/** Twelve months of payments up to `asOf`, from the stored events: every payment with an ex-day after asOf less 365 days. */
export function trailingPayments(events: ReadonlyArray<{ day: string; amount: number }>, asOf: string): number {
  const since = new Date(Date.parse(`${asOf}T00:00:00Z`) - 365 * 86_400_000).toISOString().slice(0, 10);
  return events.reduce((t, e) => (e.day > since && e.day <= asOf && Number(e.amount) > 0 ? t + Number(e.amount) : t), 0);
}

/** One figure shown against its recompute, as a reconcile subject; null when either side is missing. */
export function pair(subject: string, day: string | null, tab: string, shown: number | null | undefined, recomputed: number | null | undefined, from: string): Subject | null {
  if (shown == null || recomputed == null || !Number.isFinite(shown) || !Number.isFinite(recomputed)) return null;
  const copies: Copy[] = [{ where: `${tab} tab`, value: shown }, { where: `recomputed (${from})`, value: recomputed }];
  return { subject: `${subject} (${tab})`, day, copies };
}

/** A best bet's cost worked out from its legs (each leg's price plus its fee), or null when a leg has no price. */
export function costOfLegs(legs: ReadonlyArray<{ price: number; fee: number }> | null | undefined): number | null {
  if (!legs?.length || legs.some((l) => !l || !Number.isFinite(l.price) || !Number.isFinite(l.fee))) return null;
  return legs.reduce((t, l) => t + l.price + l.fee, 0);
}

/** Up and down counts of the last stored session recounted from the long store (closes_daily) for the same stocks. */
export function recountMoves(moves: Iterable<number | null>): { up: number; down: number; counted: number } {
  let up = 0;
  let down = 0;
  let counted = 0;
  for (const m of moves) {
    if (m == null) continue;
    counted++;
    if (m > 0) up++;
    else if (m < 0) down++;
  }
  return { up, down, counted };
}
