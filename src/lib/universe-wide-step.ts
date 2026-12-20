// Every stock's newest close against the close it already keeps (lists1, 2026-12-20; pipeline4's guard call site for
// universe-wide.server.ts). Pure. A Yahoo answer that moves a listing's close more than three times either way from
// the stored one (STEP_LIMIT.price) is held back with "guard price-step: ..." unless a stored split explains it
// (price_adjustments: factor is the price multiplier, so the split's ratio is 1 / factor). A hold never lasts: the close
// held back is kept in kv (HELD_KEY) and a LATER session's bar that agrees with it within 2% is a confirmed move and
// is written, so a real move waits one session at most and a one-off bad read (a price in pence, a wrong listing) never
// reaches a page.
import { runGuards, type Guard } from "./guards/run.ts";
import { stepProblem, type SplitLike } from "./guards/jumps.ts";
import type { Sorted } from "./ingest/door.ts";

export const HELD_KEY = "universe-wide-held";
/** At most this many held closes are kept (oldest dropped first); a few dozen is normal. */
export const HELD_MAX = 5_000;

export type WideHit = { symbol: string; close: number; prev: number | null; day: string };
export type KeptClose = { price: number | null; day: string | null };
export type HeldCloses = Record<string, { close: number; day: string }>;

/** Splits from price_adjustments rows ({ effective, factor }), as the guard reads them. */
export function splitsFromFactors(rows: ReadonlyArray<{ effective: string; factor: number }>): SplitLike[] {
  return rows.filter((r) => r.factor > 0 && Number.isFinite(r.factor)).map((r) => ({ day: String(r.effective).slice(0, 10), ratio: 1 / r.factor }));
}

/** A held close confirms only a later session's bar (a re-read of the same bar proves nothing). */
const confirming = (h: { close: number; day: string } | undefined, day: string): number | null => (h && h.day < day ? h.close : null);

/** The hits to write, the ones held back with why, and the held closes to keep for the next read. */
export function stepSort<T extends WideHit>(hits: readonly T[], kept: ReadonlyMap<string, KeptClose>, held: HeldCloses, splits: ReadonlyMap<string, readonly SplitLike[]>, now: number): Sorted<T> & { held: HeldCloses } {
  const guard: Guard<T> = {
    id: "price-step",
    check: (r) => {
      const k = kept.get(r.symbol);
      const prev = k && k.price != null && k.price > 0 && k.day ? { value: k.price, day: k.day } : null;
      return stepProblem({ kind: "price", prev, next: { value: r.close, day: r.day }, splits: splits.get(r.symbol) ?? [], held: confirming(held[r.symbol], r.day), name: "close" });
    },
  };
  const sorted = runGuards([guard], hits, { now });
  const next: HeldCloses = { ...held };
  for (const r of sorted.good) delete next[r.symbol];
  for (const b of sorted.bad) next[b.row.symbol] = { close: b.row.close, day: b.row.day };
  const keys = Object.keys(next);
  if (keys.length > HELD_MAX) for (const k of keys.sort((a, b) => (next[a].day < next[b].day ? -1 : 1)).slice(0, keys.length - HELD_MAX)) delete next[k];
  return { good: sorted.good, bad: sorted.bad, held: next };
}
