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

/** Stored read times ("YYYY-MM-DD HH:MM" UTC or ISO) as their oldest and newest; one time when they are the same read. Null when none is known. */
export function readSpan(times: ReadonlyArray<string | null | undefined>): { from: string; to: string | null } | null {
  const known = times.filter((t): t is string => !!t && Number.isFinite(parseStamp(t))).sort((a, b) => parseStamp(a) - parseStamp(b));
  if (!known.length) return null;
  const to = known[known.length - 1];
  return { from: known[0], to: parseStamp(to) - parseStamp(known[0]) > SAME_READ_MIN * 60_000 ? to : null };
}

/** Two reads closer together than this are one read to a visitor: a pass over the list takes a few minutes. */
export const SAME_READ_MIN = 5;

export type ReadOutcome = { id: string; at?: string | null };

/**
 * The read times behind one line of the question list (kpm2). `at` is the shown price's own: the page used to put the
 * newest time of the whole stored list beside every row, so a price read three hours ago said "3 min ago". `nextAt` is
 * the oldest time among the runners-up, given only when it is not the same read as the shown price's; `nextUnknown`
 * says a runner-up's time is not known.
 */
export function lineReads(leadId: string | null | undefined, nextIds: readonly string[], top: readonly ReadOutcome[]): { at: string | null; nextAt: string | null; nextUnknown: boolean } {
  const of = (id: string) => top.find((o) => o.id === id)?.at ?? null;
  const at = leadId == null ? null : of(leadId);
  const times = nextIds.map(of);
  const nextUnknown = times.some((t) => !t || !Number.isFinite(parseStamp(t)));
  const old = oldestRead(times);
  const apart = old != null && (at == null || Math.abs(parseStamp(old) - parseStamp(at)) > SAME_READ_MIN * 60_000);
  return { at, nextAt: apart ? old : null, nextUnknown };
}

/** Two read times that belong to one read, to a visitor. False when either is not known. */
export function sameRead(a: string | null | undefined, b: string | null | undefined): boolean {
  return !!a && !!b && Math.abs(parseStamp(a) - parseStamp(b)) <= SAME_READ_MIN * 60_000;
}

/**
 * The stored list's day move, kept beside a live price only while the live price is within a point of the stored
 * one. Past that the stored move is out of date (Albot vs Loge, 2026-12-02: stored 53 with +27.5 on the day, live
 * 45.5 a minute later with Polymarket's own day move +0.5), so it is dropped rather than shown beside a newer price.
 */
export function moveBesideLive(stored: number | null, live: number | null, change: number | null | undefined): number | null {
  if (change == null) return null;
  if (live == null || stored == null) return change;
  return Math.abs(live - stored) >= 0.01 - 1e-9 ? null : change;
}
