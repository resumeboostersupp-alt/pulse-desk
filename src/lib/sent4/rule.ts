// sent4: when a market's fear, or what its traders hold, is more or less than usual (register
// 2026-12-31-sent4-fear-and-positions-by-market). Pure; the page and the count of the past use the same arithmetic.
// Descriptive only: nothing here feeds a buy, a lean or a score, and no price after a reading is ever read.
export const SENT4_ID = "2026-12-31-sent4-fear-and-positions-by-market";
/** survey, flows and swing: sent5 (register 2026-12-31-sent5-surveys-flows-and-uncounted-lines). */
export type Kind = "fear" | "positions" | "funding" | "survey" | "flows" | "swing";
export type DayValue = readonly [day: string, value: number];

/** The entry's numbers. A change is a new entry. */
export const RULE = Object.freeze({
  more: 0.9, less: 0.1,
  fear: { window: 756, min: 252, maxAgeDays: 6 },
  positions: { window: 156, min: 104, maxAgeDays: 14 },
  funding: { window: 365, min: 180, maxAgeDays: 3, mean: 7 },
  // sent5's own numbers. The survey's age runs from the first day of its month, as on the Options tab.
  survey: { window: 120, min: 24, maxAgeDays: 75 },
  flows: { window: 365, min: 120, maxAgeDays: 6, days: 5 },
  swing: { window: 365, min: 180, maxAgeDays: 3, mean: 7 },
  moveDays: 28, priceWithinDays: 5,
});

const DAY = 86_400_000;
export const dayMs = (d: string): number => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);

/** Share of the earlier values that were lower, ties half; null with fewer than `min`. */
export function placeOf(earlier: readonly number[], x: number, min: number): number | null {
  if (earlier.length < min || !Number.isFinite(x)) return null;
  let low = 0, same = 0;
  for (const v of earlier) { if (v < x) low++; else if (v === x) same++; }
  return (low + same / 2) / earlier.length;
}
export type Step = "more" | "usual" | "less";
export const stepOf = (place: number): Step => (place >= RULE.more ? "more" : place <= RULE.less ? "less" : "usual");

/** The sum of each five kept trading days in a row, dated to the last of them. */
export function fiveDaySums(xs: readonly DayValue[]): DayValue[] {
  const n = RULE.flows.days;
  return xs.slice(n - 1).map((x, i): DayValue => [x[0], xs.slice(i, i + n).reduce((a, y) => a + y[1], 0)]);
}
/** The last day of a month written YYYY-MM. */
export const monthEnd = (month: string): string => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
/** The mean of each day and the six before it; a day with a gap among the seven has none. */
export function weekMeans(xs: readonly DayValue[]): DayValue[] {
  const n = RULE.funding.mean, out: DayValue[] = [];
  for (let i = n - 1; i < xs.length; i++) {
    const last = xs[i], first = xs[i - n + 1];
    if (!last || !first || dayMs(last[0]) - dayMs(first[0]) !== (n - 1) * DAY) continue;
    out.push([last[0], xs.slice(i - n + 1, i + 1).reduce((a, x) => a + x[1], 0) / n]);
  }
  return out;
}

/** The close on a day, or the last one up to five days before it. `closes` oldest first. */
export function closeAt(closes: readonly DayValue[], at: number): number | null {
  let lo = 0, hi = closes.length - 1, found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, c = closes[mid];
    if (c && dayMs(c[0]) <= at) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  const c = found >= 0 ? closes[found] : undefined;
  return c && at - dayMs(c[0]) <= RULE.priceWithinDays * DAY && c[1] > 0 ? c[1] : null;
}
/** The change in price over the days that end on the reading's own day. Never anything after it. */
export function moveBefore(closes: readonly DayValue[], day: string, days: number = RULE.moveDays): number | null {
  const end = closeAt(closes, dayMs(day)), start = closeAt(closes, dayMs(day) - days * DAY);
  return end != null && start != null ? end / start - 1 : null;
}
