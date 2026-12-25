// sig9 (G2, focus 2026-12-25): the words a monthly buy record's page shows from its first graded months. Pure; no
// figure is computed here: the mean, standard error and t come from model-portfolio.ts gapStats as stored and judged.
//
// gapStats divides by max(1, n - 1) and returns t = 0 when the standard error is 0, so with ONE scored month the pages
// read "a margin of error of 0.00%; the gap is 0.0 times that margin": a measured zero where nothing was measured. A
// spread needs two months. These words say so, and from two months on they are the pages' words as before.
//
// IMPORTS: relative ".ts" paths only, so the node test runs this file.
import type { GapStats } from "../model-portfolio.ts";

/** Fewer scored months than this and a margin of error cannot be worked out (a spread needs two). */
export const MARGIN_FROM_MONTHS = 2;

export const monthsWord = (n: number): string => `${n} month${n === 1 ? "" : "s"}`;

/** True when gapStats' se and t describe a measured spread (two months or more). */
export const hasMargin = (g: Pick<GapStats, "months">): boolean => g.months >= MARGIN_FROM_MONTHS;

/**
 * The model portfolio's "Average gap" sentence. `p` formats a fraction as the page does (e.g. "+1.20%").
 * From 2 months: "Average gap +1.20% a month over 3 months, with a margin of error of 0.50%; the gap is 2.4 times that margin."
 * At 1 month: "Average gap +1.20% a month over 1 month; no margin of error until a second month is scored."
 */
export function portfolioGapText(g: GapStats, p: (v: number) => string): string {
  const head = `Average gap ${p(g.mean)} a month over ${monthsWord(g.months)}`;
  if (!hasMargin(g)) return `${head}; no margin of error until a second month is scored. `;
  return `${head}, with a margin of error of ${p(g.se)}; the gap is ${g.t.toFixed(1)} times that margin. `;
}

/** The Picks record's "N times its margin of error" clause: the t from 2 months, else that none can be worked out. */
export const marginClause = (g: GapStats): string => (hasMargin(g) ? `${g.t.toFixed(1)} times its margin of error` : "no margin of error until a second month is scored");

/**
 * The model portfolio's forward-record head when no counted month is scored yet. A month written after the next
 * month's first session is scored and shown but not counted (sig6 onTime); before this the head said "none has been
 * scored yet" beside a table holding that month. `late`: the scored months not counted.
 */
export function noCountedHead(late: number): string {
  if (late <= 0) return "Holdings are written down at each month-end before the next month's prices exist; none has been scored yet.";
  return `${monthsWord(late)} scored but written down late (after the next month's first session), so not counted; no counted month has been scored yet.`;
}
