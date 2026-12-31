// card10: what a baseball card will say that a hockey game's card does not. Nothing shows it yet: the kinds are closed. mlb.test.ts
// holds every line to the rule for easy words. Pure.
import type { SoFar } from "../kpm157/words.ts";

/** The note beside the state word: the one thing to look up before anything else. */
export const MLB_FIRST = "Check first: who pitches. We do not know who pitches, so our chance leaves that out.";
/** `day`: when the cards are counted, in words; the opening entry names it. */
export function mlbMore(limit: string, day: string | null = null) {
  return {
    lean: "Where we and the price are far apart, it is often because of who pitches.",
    rests: "Past final scores, the park, who plays at home, and who played the day before. We do not know who pitches or who is hurt.",
    change: `A price above ${limit}, or news about who pitches.`,
    soFar: (s: SoFar) => `${s.cards} practice baseball ${s.cards === 1 ? "card" : "cards"} so far; ${s.over} ${s.over === 1 ? "is" : "are"} over. How they ended is counted once${day ? `, on ${day}` : ""}.`,
  };
}
