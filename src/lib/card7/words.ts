// card7: what a basketball card says that a hockey game's card does not. nba.test.ts holds every line to the rule for easy words. Pure.
import { dayWords } from "../kpm157/card.ts";
import type { SoFar } from "../kpm157/words.ts";
import { NBA_JUDGE } from "./ids.ts";

/** The note beside the state word: the one thing to look up before anything else. */
export const NBA_FIRST = "Check first: who is hurt or resting. Our chance leaves that out. If a main player is out, leave this one.";
export function nbaMore(limit: string) {
  return {
    lean: "Where we and the price are far apart, the price often knows of a hurt player.",
    rests: "How good each team has been, who plays at home, and who played the day before. We do not know who is hurt or resting.",
    change: `A price above ${limit}, or news that a main player will sit out.`,
    soFar: (s: SoFar) => `${s.cards} practice basketball ${s.cards === 1 ? "card" : "cards"} so far; ${s.over} ${s.over === 1 ? "is" : "are"} over. How they ended is counted once, on ${dayWords(NBA_JUDGE.on)}. Other tests hold the same bets until then.`,
  };
}
