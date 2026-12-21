// tabs28: a payer's yield now against its own last five year-ends. The same stored figures the drawer's yearly list
// draws: each complete year's regular dividends over that year's last close. A description, not a signal. Pure.

export type OwnYears = { lo: number; hi: number; years: number; from: number; to: number; words: string };

const level = (x: number) => `${(x * 100).toFixed(1)}%`;

/** Null when the yield now is not known, or fewer than three of the five years before this one have both figures. */
export function yieldAgainstOwnYears(
  now: number | null | undefined,
  years: ReadonlyArray<{ year: number; rate: number }>,
  yearEnd: ReadonlyArray<{ year: number; close: number }>,
  thisYear: number,
): OwnYears | null {
  if (now == null || !Number.isFinite(now) || now <= 0) return null;
  const close = new Map(yearEnd.map((y) => [y.year, y.close]));
  const past = years
    .filter((y) => y.year < thisYear && y.year >= thisYear - 5 && y.rate > 0 && (close.get(y.year) ?? 0) > 0)
    .map((y) => ({ year: y.year, y: y.rate / (close.get(y.year) as number) }))
    .sort((a, b) => a.year - b.year);
  if (past.length < 3) return null;
  const lo = Math.min(...past.map((p) => p.y));
  const hi = Math.max(...past.map((p) => p.y));
  const above = past.filter((p) => now > p.y).length;
  const words =
    above === past.length ? `higher than at any of its last ${past.length} year-ends`
    : above === 0 ? `lower than at any of its last ${past.length} year-ends`
    : `higher than at ${above} of its last ${past.length} year-ends`;
  return { lo, hi, years: past.length, from: past[0].year, to: past[past.length - 1].year, words: `${words} (${level(lo)} to ${level(hi)}, ${past[0].year} to ${past[past.length - 1].year})` };
}
