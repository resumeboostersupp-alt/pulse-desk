// How old a stored quote may be before two exchanges' prices are set side by side (kpm1, 2026-12-30). The event cards,
// Today's opportunities and the market boards called one exchange "cheaper", and showed a gap after fees, whatever the
// age of the two quotes: on 2026-12-29 every such mark on the first pages rested on a Kalshi price 56 to 90 minutes old.
// The limit is the verdicts' own (bet-verdict.ts VERDICT_RULE.maxQuoteAgeMin; quote-age.test.ts holds the two equal; it
// is written here because bet-verdict.ts imports the card rules). SHOWN marks only: no record, test or verdict reads
// this file, and pairGapShown, crossGap and pairBest keep their arithmetic. Pure.
import { parseStamp } from "./bet-card.ts";

export const MAX_COMPARE_AGE_MIN = 45;

export type QuoteLeg = { venue: string; at: string | null | undefined };

const NAME: Record<string, string> = { kalshi: "Kalshi", polymarket: "Polymarket" };

/** Minutes since a quote was read; null when its time is not known. */
export function quoteMinutes(at: string | null | undefined, now: number): number | null {
  const t = at ? parseStamp(at) : NaN;
  return Number.isFinite(t) ? Math.max(0, (now - t) / 60000) : null;
}

/** A quote may be compared only when its time is known and within the limit. */
export function tooOldToCompare(legs: readonly QuoteLeg[], now: number): boolean {
  return legs.some((l) => {
    const m = quoteMinutes(l.at, now);
    return m == null || m > MAX_COMPARE_AGE_MIN;
  });
}

/** The earliest of some read times (a group is as old as its oldest price); null when none is known. */
export function oldestRead(times: ReadonlyArray<string | null | undefined>): string | null {
  let out: string | null = null;
  for (const t of times) {
    if (!t || !Number.isFinite(parseStamp(t))) continue;
    if (out == null || parseStamp(t) < parseStamp(out)) out = t;
  }
  return out;
}

const minutesWord = (m: number | null) => (m == null ? "not known" : m < 1 ? "under a minute old" : m < 120 ? `${Math.round(m)} min old` : m < 48 * 60 ? `${Math.round(m / 60)} h old` : `${Math.round(m / 1440)} days old`);

/** Each exchange's price age in words: "Kalshi's price is 82 min old, Polymarket's 1 min old". */
export function legAges(legs: readonly QuoteLeg[], now: number): string {
  return legs
    .map((l, i) => {
      const m = quoteMinutes(l.at, now);
      const who = `${NAME[l.venue] ?? l.venue}'s`;
      return i === 0 ? `${who} price ${m == null ? "has no known age" : `is ${minutesWord(m)}`}` : `${who} ${m == null ? "has no known age" : minutesWord(m)}`;
    })
    .join(", ");
}

/** Why two prices are not compared, with both ages; null when they may be. The oldest quote is named first. */
export function notCompared(legs: readonly QuoteLeg[], now: number): string | null {
  if (!tooOldToCompare(legs, now)) return null;
  const age = (l: QuoteLeg) => quoteMinutes(l.at, now) ?? Infinity;
  return `Not compared: ${legAges([...legs].sort((a, b) => age(b) - age(a)), now)}.`;
}
