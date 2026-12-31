// card1: what a coin card says that a game's card does not: the price to check first, and who settles the bet at which minute.
// words.test.ts and coins.test.ts hold every line to the rule for easy words. Pure.
import type { Card } from "../kpm157/card.ts";
import { cents, clock, type SoFar } from "../kpm157/words.ts";
import { dayWords } from "../kpm157/card.ts";
import { clockWords, COIN_JUDGE, dollars, type CoinFacts } from "./ids.ts";

/** A coin's price as shown: whole dollars. */
export const coinUsd = (x: number) => dollars(Math.round(x));
const where = (c: CoinFacts) => (c.from != null && c.to != null ? `between ${coinUsd(c.from)} and ${coinUsd(c.to)}` : c.from != null ? `above ${coinUsd(c.from)}` : c.to != null ? `below ${coinUsd(c.to)}` : null);
/** The reasons of an empty list as one: where both parts give the same reason it is said once. */
export function bothWhy(first: string, coins: string | null | undefined): string {
  if (!coins) return first;
  const cut = /^We checked (.+? bets?)\. (.+)$/, a = first.match(cut), b = coins.match(cut);
  return a && b && a[2] === b[2] ? `We checked ${a[1]} and ${b[1]}. ${a[2]}` : `${first} ${coins}`;
}
/** The note beside the state word: the one thing to look up before anything else. */
export function checkFirst(c: CoinFacts): string {
  return `Check first: ${c.name} must be ${where(c)} now. If it is not, leave this one.`;
}

export function coinMore(c: Card, f: CoinFacts) {
  const w = where(f), end = Date.parse(c.endsAt!), at = clockWords(end);
  return {
    lean: "In our test, high chances of ending above a price came out up to 4 in 100 too high. The range allows for that.",
    decides: f.source === "cf" ? `Kalshi uses the average of the last minute before ${at} New York time. It is a ${f.name} price made from several exchanges, by a firm named CF Benchmarks.` : `Polymarket uses the last ${f.name} price on Binance in the minute that closes at ${at} New York time. Other exchanges can show a slightly different price.`,
    rests: `Only on how much ${f.name} moved in the last 30 days, and its price when we looked. We do not know what the news will bring.`,
    looked: `The bet: ${clock(c.priceAt)}. ${f.name}: ${coinUsd(f.price)}, ${clock(f.at)}. This card is good until ${clock(c.goodUntil)}. We look twice an hour, and coins move faster than that.`,
    change: `A price above ${cents(c.limit)}${w ? `, or ${f.name} no longer ${w}. Look that up on any big exchange` : ""}.`,
    soFar: (s: SoFar) => `${s.cards} practice coin ${s.cards === 1 ? "card" : "cards"} so far; ${s.over} ${s.over === 1 ? "is" : "are"} over. How they ended is counted once, on ${dayWords(COIN_JUDGE.on)}. Other tests hold the same bets until then.`,
  };
}
