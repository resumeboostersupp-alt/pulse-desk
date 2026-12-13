// Which days of a fund-flow table may be totalled (dataaudit M6, 2026-12-12). Pure, no imports: the page reads it.

export type FlowDayLike = { date: string; total: number; byFund: Record<string, number> };

/**
 * The funds that look not yet reported on the newest day (dataaudit M6): a fund that had a flow on at least three of
 * the four days before reads exactly 0 on the newest. The source posts a day while funds are still coming in, with 0
 * for the ones not in, so that day's total is not a total ("+$139.4M net on Dec 8" with FBTC at 0.0, against $418.1M
 * elsewhere). Empty when the newest day looks whole, or when there are fewer than five days to judge by.
 */
export function unreportedFunds(days: readonly FlowDayLike[]): string[] {
  if (days.length < 5) return [];
  const [newest, ...before] = days;
  const prior = before.slice(0, 4);
  return Object.keys(newest.byFund).filter((f) => newest.byFund[f] === 0 && prior.filter((d) => typeof d.byFund[f] === "number" && d.byFund[f] !== 0).length >= 3);
}

/** The days a total may be drawn from: the newest day is left out while it is part-reported. Newest first. */
export function wholeDays(days: readonly FlowDayLike[]): FlowDayLike[] {
  return unreportedFunds(days).length ? days.slice(1) : [...days];
}
