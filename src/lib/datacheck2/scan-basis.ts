// datacheck2 item 1 (standing check formulas:f-scan-returns red at 2026-12-22 22:00Z: 15 of 29,588 scan rows): the
// nightly scan's figures are measured on the long store's share basis, the rule pipeline7's remeasure and the check use.
//
// The cause, read on stored rows: the scan measured ret5, ret20, z and the 63-session flags from Yahoo's chart as it
// came. Yahoo's chart applies only the splits Yahoo lists. Two share changes it lacks were recorded in the long store
// (closes_daily.adj_factor, by pipeline7's splits step): CBSH's yearly 5% stock dividend of 2026-12-01 and EMBJ's
// 4-for-1 of 2026-11-16. So each night the scan rewrote its ten newest rows from the chart (CBSH 2026-12-22: a
// 20-session move of -16.7% where the long store gives -12.6%; EMBJ 2026-12-09: -75.4% against -1.6%), and the next
// morning's remeasure (reconcile, 06:33Z) put them back: the Screener's 20-session move flipped each night.
//
// The rule: a chart close whose day the long store holds at the same raw close (within AGREE) is taken on the long
// store's basis, close * adj_factor. A chart close that already equals the stored close times its factor (Yahoo has
// re-based for a split it lists) or that the store lacks is used as it is. Only the measured figures move; the close a
// scan row stores is still the close as read.
import { AGREE } from "../closes-daily.ts";

export type FactorRow = { day: string; close: number; factor: number };

/** The chart's closes on the long store's basis (a new array; `closes` is not changed). `stored`: the stock's closes_daily rows whose factor is not 1. */
export function onStoreBasis(days: readonly string[], closes: readonly number[], stored: readonly FactorRow[] | undefined): number[] {
  if (!stored?.length) return [...closes];
  const at = new Map(stored.map((r) => [r.day, r]));
  return closes.map((c, i) => {
    const r = at.get(days[i]);
    if (!r || !(c > 0) || !(r.close > 0) || !(r.factor > 0)) return c;
    // Already re-based by the chart (Yahoo lists the split): the chart is on today's basis as it is.
    if (Math.abs(Math.log(c / (r.close * r.factor))) <= AGREE) return c;
    return Math.abs(Math.log(c / r.close)) <= AGREE ? c * r.factor : c;
  });
}
