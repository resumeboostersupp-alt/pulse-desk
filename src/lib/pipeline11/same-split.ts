// pipeline11 (amendment 2026-12-21-pipeline11-share-basis rule 4): when two listed splits are one split. Pure.
//
// The site holds two split lists: Marketstack's (marketstack_splits, the ratio written to three decimals: 0.167 for a
// 1-for-6) and Yahoo's (dividend_profiles.splits, the ratio in full: 0.1666667). The readers join them, so the same
// split arrives twice. It was counted twice wherever the two did not match to 1e-9 (split-after.ts) or to 1%
// (value/score.ts): MIN's 1-for-6 of 2026-10-08 gave 0.167 x 0.1667 = 0.028 in "since the trade", and a 1-for-75
// (0.013 against 0.01333, 2.5% apart) was counted twice on the Undervalued list. One rule now, used by every reader.

/** Two ratios are the same split's when within this (in logs) or equal at three decimals. */
export const SAME_RATIO = 0.01;

const round3 = (x: number) => Math.round(x * 1000) / 1000;
/** A ratio written to at most three decimals (Marketstack's way), so a fuller one of the same split is the better. */
export const isRounded = (x: number): boolean => Math.abs(x - round3(x)) < 1e-9;

/** The same size: within SAME_RATIO, or one is the other written to three decimals. */
export function sameRatio(a: number, b: number): boolean {
  if (!(a > 0) || !(b > 0)) return false;
  if (Math.abs(Math.log(a / b)) < SAME_RATIO) return true;
  return (isRounded(a) && Math.abs(round3(b) - a) < 1e-9) || (isRounded(b) && Math.abs(round3(a) - b) < 1e-9);
}

const dayMs = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);

/**
 * One entry per split: entries within `days` calendar days of one already kept, with the same ratio (sameRatio), are
 * that split again. The earliest dating stands (Marketstack's is the ex-date); its ratio is replaced by a fuller one
 * (Yahoo's) when the kept one is written to three decimals. Ascending by day. Entries with no usable day or ratio drop.
 */
export function oneEach<T extends { day: string }>(list: readonly T[], ratioOf: (x: T) => number, withRatio: (x: T, ratio: number) => T, days: number): T[] {
  const ok = list.filter((s) => s && typeof s.day === "string" && Number.isFinite(dayMs(s.day)) && ratioOf(s) > 0 && Number.isFinite(ratioOf(s))).slice().sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const kept: T[] = [];
  for (const s of ok) {
    const k = kept.findIndex((x) => Math.abs(dayMs(x.day) - dayMs(s.day)) <= days * 86_400_000 && sameRatio(ratioOf(x), ratioOf(s)));
    if (k < 0) kept.push(s);
    else if (isRounded(ratioOf(kept[k])) && !isRounded(ratioOf(s))) kept[k] = withRatio(kept[k], ratioOf(s));
  }
  return kept;
}
