// card15: for each kind of practice card, the one day its record is read and how often a real gain would show by then. The days are
// the register's; the shares are from research/card15 (made-up bets only: no price, no ending), the lower of two ways of working
// them out, at the middle guess of cards a day. Nothing here changes a test, a bar or a day. Pure.
import { COIN_JUDGE } from "../card1/ids.ts";
import { LINE_JUDGE } from "../card2/ids.ts";
import { NBA_JUDGE } from "../card7/ids.ts";
import { WX_JUDGE } from "../card13/ids.ts";
import { dayWords } from "../kpm157/card.ts";
import { COIN_KIND, isNba, JUDGE, LINE_KIND, WX_KIND } from "../kpm157/kinds.ts";

export const KNOW_SWITCH_KEY = "card15-know";
export type Know = { id: "hockey" | "coins" | "weather" | "nba" | "lines"; name: string; on: string; /** of 100 such records, how many would show a true gain of 4 cents a share, rounded down */ in100: number; pace: string };
export const KNOW: readonly Know[] = [
  { id: "hockey", name: "Hockey", on: JUDGE.on, in100: 0, pace: "one or two cards a day, for all kinds of hockey bet together," },
  { id: "coins", name: "Bitcoin and Ether", on: COIN_JUDGE.on, in100: 9, pace: "one card a day" },
  { id: "weather", name: "Weather long shots", on: WX_JUDGE.on, in100: 44, pace: "one or two cards a day" },
  { id: "nba", name: "NBA", on: NBA_JUDGE.on, in100: 17, pace: "three cards a day, for all kinds of NBA bet together," },
  { id: "lines", name: "Bookmakers' odds", on: LINE_JUDGE.on, in100: 0, pace: "less than one card a week" },
];
export const knowOf = (kind: string): Know => KNOW.find((k) => k.id === (kind === COIN_KIND.kind ? "coins" : isNba(kind) ? "nba" : kind === LINE_KIND.kind ? "lines" : kind === WX_KIND.kind ? "weather" : "hockey"))!;

/** One day, and what it can tell. Never "we will know" for a day that will most likely be too early. */
export const knowWords = (k: Know): string =>
  `We will check the results one time only, on ${dayWords(k.on)}. That may be too early to tell. We do not know if these cards make money. Suppose they did make 4¢ on each share. Our check would ${k.in100 < 2 ? "almost surely miss it" : `have about a ${k.in100} in 100 chance of spotting it`}. Seeing no gain would not prove there is none. We guess that ${k.pace} will appear. With fewer, the chance is lower.`;
export const KNOW_LABEL = "When we will check";
export const KNOW_TITLE = "When we will check which practice cards make money";
export const KNOW_FOOT = "Other tests need the same bets, so nobody may look at the results sooner. That is why one test over all the cards would not give an earlier first answer.";
