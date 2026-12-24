// sig5 (brief item 1): the Picks month-end step's time inside a collector run. Pure.
// Before: the collector called stepPicks(sql) with no budget, so the step read for its own 20 s whatever was left of the
// run (a step may start with 6 s left, collector-budget.ts STEP_FLOOR_MS). A run cut off by the host saves nothing of
// the reads it made (the stage is written at the end of each pass), so a step that always starts late could never move.
export const PICKS_BUDGET_MS = 20_000;
/** Kept back for the stage write after the reads. */
export const PICKS_WRITE_MS = 3_000;

/** The reads' budget for a step that must end by `until`: at most 20 s, never past `until` less the write's share. */
export function picksBudget(until: number, now: number): number {
  const left = until - now - PICKS_WRITE_MS;
  return Math.max(0, Math.min(PICKS_BUDGET_MS, Number.isFinite(left) ? left : 0));
}
