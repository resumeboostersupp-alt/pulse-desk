// Splits after a price was read (dataaudit5 D6, from dataaudit3 E2 / dataaudit4 M12). A close stored once (a House
// trade's price on its trade date, read from Yahoo's split-adjusted series) is on the share basis of the day it was
// read. A split after that day puts today's price on another basis: "since the trade" on a 2-for-1 would read -50%.
// The stored close is divided by the product of the split factors that took effect after the read and by today.
// Pure: tested in dataaudit5.test.ts.

export type SplitEvent = { day: string; factor: number };

/** The product of split factors (new shares per old: 2 for a 2-for-1, 0.1 for a 1-for-10) with readDay < day <= today. */
export function splitFactorAfter(splits: readonly SplitEvent[] | null | undefined, readDay: string | null, today: string): number {
  if (!splits?.length || !readDay) return 1;
  let f = 1;
  const seen = new Set<string>();
  for (const s of splits) {
    if (!s || seen.has(s.day) || !(Number.isFinite(s.factor) && s.factor > 0) || s.factor === 1) continue;
    if (s.day > readDay && s.day <= today) {
      f *= s.factor;
      seen.add(s.day);
    }
  }
  return f;
}

/** A stored close on today's share basis; null stays null. */
export const onTodaysBasis = (close: number | null, factor: number): number | null => (close == null || !(factor > 0) ? close : close / factor);
