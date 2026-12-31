// card18 (register 2026-12-31-card18-practice-size-seasons): what made-up winters did to a made-up $100, in easy words, and one made-up
// run of bets as a small picture. Shown only while its switch is on. No amount, card, limit or record is changed by anything here:
// the entry's limits were tried and none met its bars, so the rule for the amount stays as it was. Pure.
import { knowOf, type Know } from "../card15/know.ts";
import { pastShare } from "../card13/words.ts";
import type { Card } from "../kpm157/card.ts";
import { usualLosingRun } from "../kpm157/words.ts";
import { practiceSeasons } from "./season-results.ts";

export const SEASONS_ID = "2026-12-31-card18-practice-size-seasons";
export const WINTER_SWITCH_KEY = "card18-winter";
export const RUN_LABEL = "A losing run is normal", WINTER_LABEL = "What a whole winter could do", BETS = 50;

const inHundred = (n: number) => (n <= 1 ? "Almost none" : `About ${n} in 100`);
const NAME: Record<Know["id"], string> = { hockey: "hockey cards", coins: "Bitcoin and Ether cards", weather: "weather cards", nba: "NBA cards", lines: "cards from bookmakers' odds" };
const SHORT: Record<Know["id"], string> = { hockey: "hockey", coins: "Bitcoin and Ether", weather: "weather", nba: "NBA", lines: "bookmakers' odds" };
/** For one card: its kind alone with a made-up $100 of its own, as the amounts are set. */
export function winterWords(kind: string): string {
  const id = knowOf(kind).id, x = practiceSeasons.halfLost[id];
  return `We made up thousands of winters on a computer. Each began with $100 for ${NAME[id]} only. How many lost half of it or more at some point? ${inHundred(x.right)}, if our number is right. ${inHundred(x.nothing)}, if our number is no better than the price. We do not know yet which is true.`;
}
/** Under the list, once cards of two kinds or more are open. */
export function togetherWords(cards: readonly Pick<Card, "kind">[]): string | null {
  const kinds = [...new Set(cards.map((c) => knowOf(c.kind).id))], x = practiceSeasons.halfLost.all;
  if (kinds.length < 2) return null;
  return `These are ${kinds.length} kinds of card: ${kinds.map((k) => SHORT[k]).join(", ")}. Each kind has its own made-up $100. One $100 for all kinds together would be spent too fast. We tried that in made-up winters. How many lost half of it or more? ${inHundred(x.right)}, if our numbers are right. ${inHundred(x.nothing)}, if they are no better than the price.`;
}

/** The chance the card's own words about a losing run rest on (kpm157/words.ts). */
export const runChance = (c: Pick<Card, "price" | "chance" | "weather">): number => (c.weather ? pastShare(c.price) : c.chance);
const longest = (won: readonly boolean[]) => won.reduce((a, w) => (w ? { now: 0, most: a.most } : { now: a.now + 1, most: Math.max(a.most, a.now + 1) }), { now: 0, most: 0 }).most;
/** One made-up run of 50 bets: as many wins as the chance says, give or take one, and the usual longest losing run. The same for the same chance. */
export function madeUpRun(p: number): { won: boolean[]; longest: number } | null {
  const run = usualLosingRun(p, BETS), wins = Math.round(p * BETS);
  for (let seed = 1; seed <= 2000; seed++) {
    let s = seed;
    const won = Array.from({ length: BETS }, () => { s = (s * 48271) % 2147483647; return s / 2147483647 < p; });
    if (Math.abs(won.filter(Boolean).length - wins) <= 1 && longest(won) === run) return { won, longest: run };
  }
  return null;
}
export const runCaption = (r: { won: readonly boolean[]; longest: number }) => `One made-up run of ${BETS} bets like this one, if our number is right. Full box: lost. Empty box: won. Here ${r.won.filter(Boolean).length} won, and the longest losing run was ${r.longest}.`;
