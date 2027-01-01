// kpm5 (2026-12-30): whether a kept pair may be called a lock-in. A pair pays "whichever way it settles" only when its
// two listings are the same bet. The Best bets list checked the pairs it found itself (best-bets.ts setAsideOf) but took
// the pairs the regular gap check had kept as they came: all 21 "true lock-ins" of 2026-12-30 were pairs the same list
// had set aside. Every place that says "lock-in" asks here. A pair nobody checked is not accepted. Pure.

/** What the page's rule check says of a pair: `same` only when it accepts the two listings as one bet. */
export type PairCheck = { same: boolean; /** What differs, or what cannot be confirmed, in a full sentence. */ words: string; /** Set when the two rules pay on different things (bet-terms.ts paysApart): two bets, so not even their prices are set against each other. */ apart?: true; /** kpm192: refused by the points of pair-points.ts alone: no lock-in, but a row about one listing is joined and priced as before. */ points?: true };

export const UNCHECKED: PairCheck = { same: false, words: "The two listings' rules have not been set side by side here." };
export const DEADLINE_WORDS = "The two questions were matched on their words; their rules were not compared.";

/**
 * Kinds that rest on two separately written questions being one bet: a pair across the exchanges, and two questions on
 * one exchange that differ only in their deadline. The other kinds rest on one question's own outcomes or rungs.
 */
const TWO_QUESTIONS: ReadonlySet<string> = new Set(["cross", "deadline"]);

export const needsCheck = (kind: string): boolean => TWO_QUESTIONS.has(kind);

/** Why a kept set is not called a lock-in, in words; null when it may be. */
export function notLockIn(l: { kind: string; check?: PairCheck | null }): string | null {
  if (!needsCheck(l.kind) || l.check?.same === true) return null;
  return l.check?.words || (l.kind === "deadline" ? DEADLINE_WORDS : UNCHECKED.words);
}
