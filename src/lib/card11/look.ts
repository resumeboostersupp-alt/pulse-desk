// card11: today's open cards in one look: a line a card with its state word, the pick, the most to pay and when it ends. BET first, then
// the soonest to end; never by payout. And the one sentence for a card and a BUY of the boards on the same event. Pure.
import type { Card } from "../kpm157/card.ts";
import { cents } from "../kpm157/words.ts";

export const ABOUT = "Each card is one bet: nothing is bought here, and real money stays at $0 until that kind of bet makes money in a test.";

const isOpen = (c: Pick<Card, "state">) => c.state === "BET" || c.state === "PRACTICE ONLY";
const endOf = (c: Pick<Card, "endsAt">) => { const t = Date.parse(c.endsAt ?? ""); return Number.isFinite(t) ? t : Infinity; };
/** Open cards: BET before PRACTICE ONLY, in each the soonest to end first; one with no known end last. The list given is not changed. */
export const soonestFirst = <T extends Pick<Card, "state" | "endsAt">>(cards: readonly T[]): T[] =>
  cards.filter(isOpen).sort((a, b) => Number(b.state === "BET") - Number(a.state === "BET") || (endOf(a) === endOf(b) ? 0 : endOf(a) - endOf(b)));

const some = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** "ends in about 4 hours". A game's end is a rough one, a coin bet's is exact. */
export function endsIn(c: Pick<Card, "endsAt" | "coin">, now: number): string {
  const min = (endOf(c) - now) / 60_000, about = c.coin ? "" : "about ";
  if (!Number.isFinite(min)) return "ends when the game is over";
  if (min < 10) return "ends in the next few minutes";
  if (min < 90) return `ends in ${about}${Math.round(min / 10) * 10} minutes`;
  return min < 48 * 60 ? `ends in about ${some(Math.round(min / 60), "hour")}` : `ends in about ${some(Math.round(min / 1440), "day")}`;
}

/** One card needs no list: it stands right below. */
export const oneOpen = (c: Card, now: number) => `1 open now. It ${endsIn(c, now)}.`;

export type LookLine = { state: Card["state"]; pick: string; pay: string; ends: string };
/** The day of a coin bet is left to the card: the line says how long it still runs. */
export const lookLine = (c: Card, now: number): LookLine => ({ state: c.state, pick: `Pick ${c.pick}: ${c.what.replace(/ New York time(?: on \w+, \w+ \d+|, as \w+, \w+ \d+, starts)\?$/, "?")}`, pay: `Pay up to ${cents(c.limit)}.`, ends: endsIn(c, now) });
export function lookTitle(cards: readonly Pick<Card, "state">[]): string {
  const bets = cards.filter((c) => c.state === "BET").length;
  return `${cards.length} open now${bets && bets < cards.length ? ": BET first, then the soonest to end" : ", the soonest to end first"}`;
}

/** Marks the cards whose event also carries a BUY on the boards. The BUY itself is not touched. */
export const markBuys = (cards: readonly Card[], events: ReadonlySet<string>): Card[] => cards.map((c) => { const { boardBuy: _was, ...rest } = c; return events.has(c.eventKey) ? { ...rest, boardBuy: true } : rest; });
/** The events of the questions that carry a BUY now. */
export const eventsOf = (list: ReadonlyArray<{ venue: string; id: string; eventKey: string }>, buys: ReadonlySet<string>): Set<string> => new Set(list.filter((x) => buys.has(`${x.venue}|${x.id}`)).map((x) => x.eventKey));
export function buyWords(cards: readonly Pick<Card, "state" | "event" | "boardBuy">[]): string | null {
  const on = [...new Set(cards.filter((c) => isOpen(c) && c.boardBuy).map((c) => c.event))];
  return on.length ? `The boards also have a BUY on ${on.length > 2 ? `${on.length} of these` : on.join(" and on ")}: it only says that our chance is higher than the price, and that is not proven.` : null;
}
