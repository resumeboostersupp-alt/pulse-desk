// audit1 (register amendment 2026-12-21-audit1-dividend-marks-impossible-excluded): which dividend marks the monthly
// dividend portfolios leave out. Marks are never rewritten (dividend_marks is insert-only); a mark with an impossible
// close or yield stays in the table and is left out of every arm and of benchmark A, and each cohort counts them.
// The bounds are the data-status rule "impossible" on dividend_marks (data-status/registry.ts, dataaudit9). Pure.

/** A yield above this (a fraction: 0.5 is 50%) is a unit, share-basis or one-off error, not a dividend rate. */
export const MARK_YIELD_MAX = 0.5;

export type MarkFigures = { close: number | null; yield_t: number | null; yield_f: number | null };

/** Why a mark is left out, or null when it is usable. A missing forward yield is not a reason. */
export function markImpossible(m: MarkFigures): string | null {
  if (!(Number(m.close) > 0)) return "close at or below zero";
  for (const [name, y] of [["trailing", m.yield_t], ["forward", m.yield_f]] as const) {
    if (y == null) continue;
    if (!Number.isFinite(y) || y < 0) return `${name} yield below zero`;
    if (y > MARK_YIELD_MAX) return `${name} yield over ${MARK_YIELD_MAX * 100}%`;
  }
  return null;
}
