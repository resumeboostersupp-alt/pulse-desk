// cicd1: the types of the two cron readers src/lib/missed-runs.ts imports from actions-upkeep-lib.mjs. The site's
// typecheck reads this file instead of type-checking the untyped script (checkJs would flag every parameter).
/** The latest time at or before `nowMs` (whole minutes) a set of cron lines fires; null within `lookbackDays`. */
export function lastFire(lines: readonly string[], nowMs: number, lookbackDays?: number): number | null;
/** Every fire time in (fromMs, toMs], for the expected-against-actual count. */
export function firesBetween(lines: readonly string[], fromMs: number, toMs: number): number[];
