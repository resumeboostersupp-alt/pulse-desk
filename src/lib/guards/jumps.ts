// The guard library, part 2: a new value against the stored previous one (pipeline4). Pure. A figure that moved further
// than its kind can move between two reads is held back unless a split explains the step. A hold never lasts: the
// caller passes the value it held last time as `held`, and a new read that agrees with it (within 2%) is a confirmed
// move and passes, so a real move is held for one read at most and a one-off bad read never reaches a page.

/** A split: `ratio` new shares per old (2 for a 2-for-1, 0.1 for a 1-for-10), effective on `day`. */
export type SplitLike = { day: string; ratio: number };

/** How far a figure may step between two reads before a split must explain it, as a ratio (new over old) each way. */
export const STEP_LIMIT = {
  /** A close or price, one session to the next: a third or three times (a real biotech move fits; a 10-for-1 split does not). */
  price: 3,
  /** A filed share count, one filing to the next: a quarter or four times (an offering rarely quadruples the count). */
  "share-count": 4,
} as const;

/** How close a step must be to a split's ratio (or the product of the splits between) for the split to explain it. */
export const SPLIT_EXPLAINS_WITHIN = 0.25;
/** How close a new value must be to the value held last time to count as the same, confirmed move. */
export const CONFIRM_WITHIN = 0.02;

/** The product of the split ratios dated after `from` and on or before `to` (1 when none): how many new shares per old. */
export function splitsBetween(splits: readonly SplitLike[] | null | undefined, from: string, to: string): number {
  let m = 1;
  for (const s of splits ?? []) if (s.day > from && s.day <= to && s.ratio > 0) m *= s.ratio;
  return m;
}

export type Step = {
  kind: keyof typeof STEP_LIMIT;
  prev: { value: number; day: string } | null | undefined;
  next: { value: number; day: string };
  splits?: readonly SplitLike[] | null;
  /** The value this guard held back on the previous read, if any: a new value that agrees with it is a confirmed move. */
  held?: number | null;
  name?: string;
};

/**
 * Why the step from `prev` to `next` is not believable, or null. A price moves inversely to a split (a 2-for-1 halves
 * it), a share count moves with it (a 2-for-1 doubles it). No previous value, or a non-positive one, is no problem here.
 */
export function stepProblem(s: Step): string | null {
  const name = s.name ?? s.kind;
  const p = s.prev;
  if (!p || !(p.value > 0) || !(s.next.value > 0)) return null;
  const r = s.next.value / p.value;
  const lim = STEP_LIMIT[s.kind];
  if (r <= lim && r >= 1 / lim) return null;
  if (s.held != null && s.held > 0 && Math.abs(s.next.value / s.held - 1) <= CONFIRM_WITHIN) return null;
  const [from, to] = p.day < s.next.day ? [p.day, s.next.day] : [s.next.day, p.day];
  const m = splitsBetween(s.splits, from, to);
  // What the splits alone make of the step: a share count times m, a price over m.
  const expected = s.kind === "share-count" ? m : 1 / m;
  if (m !== 1 && Math.abs(r / expected - 1) <= SPLIT_EXPLAINS_WITHIN) return null;
  // Stable words (the quarantine groups by reason); the values are in the kept sample row.
  return `${name} stepped ${r >= 1 ? "up" : "down"} more than ${lim}x from the kept value ${m !== 1 ? "and the splits between do not explain it" : "with no split to explain it"}`;
}

/**
 * A share count the short position dwarfs is not the listing's count (tabs17, FBYD 2026-12-20: 2.65 million shares
 * short against a filed count of 10). Short interest can top the shares out, rarely; past twice the count, the count is wrong.
 */
export function shortOverCount(shortShares: number | null | undefined, count: number | null | undefined, max = 2): string | null {
  if (shortShares == null || count == null || !(count > 0) || !(shortShares > 0)) return null;
  return shortShares > max * count ? `share count under 1/${max} of the shares sold short: the count is not this listing's` : null;
}
