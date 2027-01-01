// card34 and card35: what the bet cards say to an ear and to a first visit. betName: which bet a heading and a button speak of. changeWords:
// what is read out when a card opens or ends. FIRST: three sentences for a visitor who has never seen such a page, shown until closed, and
// only while the switch is on (first.server.ts). No word of a card's four lines comes from here. Pure.
import type { Card } from "../kpm157/card.ts";
import { closedCard } from "../kpm157/words.ts";

/** "Will the Bears beat the Foxes? Pick YES on Kalshi.": the first of the card's four lines, so the ear hears the words the eye sees. */
export const betName = (c: Card): string => closedCard(c).what;

type Named = { key: string; what: string };
const bets = (n: number) => `${n} ${n === 1 ? "bet" : "bets"}`;
/** What to read out when the open cards change; null while the same cards are open, whatever else moved (a time, a price, the order). */
export function changeWords(was: readonly Named[], now: readonly Named[]): string | null {
  const a = new Set(was.map((c) => c.key)), b = new Set(now.map((c) => c.key)), more = now.filter((c) => !a.has(c.key)), gone = was.filter((c) => !b.has(c.key));
  if (!more.length && !gone.length) return null;
  const part = (list: readonly Named[], one: string, many: string) => (list.length === 1 ? [`${one}: ${list[0].what}`] : list.length ? [`${bets(list.length)} ${many}.`] : []);
  return [...part(more, "New", "are new"), ...part(gone, "No longer open", "are no longer open"), now.length ? `${bets(now.length)} open now.` : "No bet is open now."].join(" ");
}

export const FIRST_KEY = "pd-bet-cards-first";
export const FIRST_TITLE = "New to this? Three things to know";
export const FIRST = [
  "A share is one side of a yes-or-no bet: it pays $1 if that side is right, $0 if wrong.",
  "A practice card is a bet we only test: you write it down with made-up money and pay nothing.",
  "Nothing is bought on this page: Kalshi and Polymarket, where people make such bets, are other sites.",
] as const;
/** Shown until the visitor closes it on this device. */
export const firstOpen = (kept: string | null | undefined): boolean => kept !== "closed";
/** The list's own first sentence, less what the three sentences above it say already. */
export const lessSaid = (s: string): string => s.replace("We place no bets. ", "").replace("PRACTICE ONLY means $0 of real money. ", "").replace("Each card is one bet: nothing is bought here, and real money stays at $0 until that kind", "Real money stays at $0 until a kind");
