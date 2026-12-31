// card8: what a football card will say that a hockey game's card does not. Nothing shows it yet: the kinds are closed. nfl.test.ts holds
// every line to the rule for easy words. Pure.
import type { SoFar } from "../kpm157/words.ts";

/** The note beside the state word: the one thing to look up before anything else. */
export const NFL_FIRST = "Check first: who is hurt, and who plays quarterback. Our chance leaves that out. If a main player is out, leave this one.";
/** `day`: when the cards are counted, in words; the opening entry names it. */
export function nflMore(limit: string, day: string | null = null) {
  return {
    lean: "Where we and the price are far apart, the price often knows of a hurt player.",
    rests: "Past final scores and who plays at home. We do not know who is hurt or who plays quarterback.",
    change: `A price above ${limit}, or news about the quarterback or another main player.`,
    soFar: (s: SoFar) => `${s.cards} practice football ${s.cards === 1 ? "card" : "cards"} so far; ${s.over} ${s.over === 1 ? "is" : "are"} over. How they ended is counted once${day ? `, on ${day}` : ""}.`,
  };
}
