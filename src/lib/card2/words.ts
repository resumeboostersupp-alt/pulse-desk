// card2: what a card from the bookmakers' odds says that a card of our own chance does not. words.test.ts holds every line to the
// rule for easy words. Pure.
import { dayWords, type Card } from "../kpm157/card.ts";
import { cents, clock, type SoFar } from "../kpm157/words.ts";
import { LINE_JUDGE, type LineFacts } from "./ids.ts";

/** The note beside the state word, on the closed card. */
export const LINE_FIRST = "This chance is the bookmakers', not ours. Check first: is a top player out? If so, leave this one.";
export const lineWhy = (times: string, of: number) => `The bookmakers' odds say this pick is right about ${times} in ${of}.`;
export function lineMore(c: Card, f: LineFacts) {
  return {
    lean: `${f.league === "NFL" ? "Over eight past football seasons" : "In football, over eight past seasons,"} such odds were off by up to 4 in 100.${f.league === "NFL" ? "" : " We have not checked this sport."}`,
    rests: `The odds of ${f.books} bookmakers. Those are firms that take bets on games. We took out their cut and used the average. We did not work out a chance of our own.`,
    looked: `The odds: ${clock(f.said)}. The price: ${clock(c.priceAt)}. This card is good until ${clock(c.goodUntil)}.`,
    change: `A price above ${cents(c.limit)}, new odds, or news about a player.`,
    soFar: (s: SoFar) => `${s.cards} practice ${s.cards === 1 ? "card" : "cards"} from bookmakers' odds so far; ${s.over} ${s.over === 1 ? "is" : "are"} over. How they ended is counted once, on ${dayWords(LINE_JUDGE.on)}. Other tests hold the same bets until then.`,
  };
}
