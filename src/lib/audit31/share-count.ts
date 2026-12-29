// audit31 (register 2026-12-29-audit31-debt-share-count-two-versions, rules 2 and 3): a market value is a price times a
// filed share count, and the count can be of something else than what is priced: a foreign company listed as depositary
// shares files its ordinary shares, several to each depositary share, and a company with two classes can file one. The
// exchange list's own count (its market value over its price that day) is the check. Pure.
import { shareSpan, type Listed } from "../pipeline12/share-change.ts";

/** The exchange list's own share count and the day the list was built; and whether the listing is a depositary share. */
export type ListedCount = { shares: number | null; day: string; depositary: boolean };
/** Further apart than this, either way, the two counts are not of the same thing. */
export const COUNT_APART = 1.5;

const n = (x: number) => Math.round(x).toLocaleString("en-US");
/** The filed count over the exchange list's, both on the list's day; null when they cannot be compared. */
export function countsApart(count: { value: number; asOf: string }, listed: ListedCount, splits: readonly Listed[]): number | null {
  if (!listed.shares || !(listed.shares > 0) || !(count.value > 0)) return null;
  const before = count.asOf <= listed.day;
  const span = before ? shareSpan(splits, count.asOf, listed.day) : shareSpan(splits, listed.day, count.asOf);
  return span.unknown.length ? null : (before ? count.value * span.multiple : count.value / span.multiple) / listed.shares;
}

/** Why the filed count cannot be put on this listing's price, in a sentence's words; null when it can. */
export function countDoubt(count: { value: number; asOf: string } | null | undefined, listed: ListedCount | null | undefined, splits: readonly Listed[] = []): string | null {
  if (!count || !listed) return null;
  const r = countsApart(count, listed, splits);
  if (r == null) return listed.depositary ? "it is listed here as depositary shares, the site does not hold how many ordinary shares each one stands for, and nothing on file checks the count" : null;
  if (r <= COUNT_APART && r >= 1 / COUNT_APART) return null;
  const two = `the company's filing counts ${n(count.value)} shares (${count.asOf}) and the exchange's own list about ${n(listed.shares as number)} (${listed.day})`;
  return listed.depositary ? `${two}: it is listed here as depositary shares, each of which can stand for several ordinary shares, and the site does not hold how many` : `${two}, so one of them does not count every share`;
}
