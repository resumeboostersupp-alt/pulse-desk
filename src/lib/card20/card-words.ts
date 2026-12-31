// card20: "Show me more" on a card in the order people ask (how much, why, what could go wrong, when we check, the rules), when a bet
// ends in New York time, and a few sentences readers stopped at, said again. Every entry kpm157/words.ts gives is still there. The
// closed card and its four lines are not touched. Shown only while the switch is on (easy.server.ts). Pure.
import { togetherWords, winterWords } from "../card18/winter.ts";
import type { Card } from "../kpm157/card.ts";
import type { More } from "../kpm157/words.ts";
import { awayWords, endWords, hourWords, upper } from "./when.ts";

const endOf = (c: Pick<Card, "endsAt">) => { const t = Date.parse(c.endsAt ?? ""); return Number.isFinite(t) ? t : null; };
/** A game's end is a rough one; a coin's minute and a weather day's end are exact. */
const rough = (c: Pick<Card, "coin" | "weather">) => !c.coin && !c.weather;
/** "ends tonight at about 9:30 PM ET", for the list of open cards. */
export function endsAt(c: Pick<Card, "endsAt" | "coin" | "weather">, now: number): string {
  const t = endOf(c);
  return t == null ? "ends when the game is over" : `ends ${endWords(t, now, rough(c))}`;
}
export const oneOpenEasy = (c: Card, now: number) => `1 open now. It ${endsAt(c, now)}.`;

const PRICE_RIGHT = "if the price is right and our number is not";
/** card18's text with the words readers stopped at ("no better than the price") said plainly. */
const did = (s: string) => s.replace(/(Almost none|About \d+ in 100), if/g, "$1 did, if");
export const winterEasy = (kind: string) => did(winterWords(kind)).replace("if our number is no better than the price", PRICE_RIGHT);
export const togetherEasy = (cards: readonly Pick<Card, "kind">[]) => { const s = togetherWords(cards); return s && did(s).replace("if they are no better than the price", "if the prices are right and our numbers are not"); };
/** The line under the small picture: a weather run is made from what past picks did, not from our number. */
export const runEasy = (caption: string, c: Pick<Card, "weather">) => (c.weather ? caption.replace("if our number is right", "if they do as well as the past ones") : caption);

export const GROUPS = ["How much", "Why", "What could go wrong", "When we check", "The rules"] as const;
export type Group = (typeof GROUPS)[number];
const GROUP: Readonly<Record<string, Group>> = {
  "If you are wrong": "How much", "If you are right": "How much", "Big payout, small chance": "How much", "How long your money is tied up": "How much",
  "How sure are we": "Why", "What it rests on": "Why", "When we looked": "Why",
  "What would change our mind": "What could go wrong", "A losing run is normal": "What could go wrong",
  "What \"not proven yet\" means": "When we check", "How we have done so far": "When we check",
  "Who decides": "The rules", "What is measured": "The rules", "When it is decided": "The rules",
};
export const AFTER = "After that, do not use this card: its price and our number are too old by then. The bet itself still runs on.";

export type RuleKind = "game" | "coin" | "weather";
/** By "venue|id": the line of rules.ts, worked out on the server. */
export type RuleLines = Record<string, string>;
export const RULE_LABEL: Record<RuleKind, string> = { game: "Overtime, a tie, a game moved or called off", coin: "If the price is missing", weather: "If the report is late or changed" };
export const VENUE_NAME = (venue: string) => (venue === "polymarket" ? "Polymarket" : "Kalshi");
export const lookThere = (venue: string) => `Read the full rule on ${VENUE_NAME(venue)} first.`;
export const kindOf = (c: Pick<Card, "coin" | "weather">): RuleKind => (c.coin ? "coin" : c.weather ? "weather" : "game");

function easier(c: Card, m: More, now: number): More {
  const t = endOf(c), open = c.state === "BET" || c.state === "PRACTICE ONLY", when = t != null && t > now ? endWords(t, now, rough(c)) : null;
  if (m.label === "When it is decided" && when) return { ...m, text: c.weather ? `The day ends ${when}. The report comes out ${hourWords(t!) === "midnight" ? "the next morning" : "later that morning"}, and Kalshi pays after that.` : `${upper(when)}, ${awayWords(t!, now)}.${rough(c) ? " That is our guess of when the game is over." : ""}` };
  if (m.label === "How long your money is tied up" && when && t! - now <= 36 * 3600_000) return { ...m, text: c.weather ? `Until the day is over, ${when}, and Kalshi has paid. It pays once the day's report is out.` : `Until the bet is over, ${when}, and the exchange has paid.` };
  if (m.label === "When we looked" && open) return { ...m, text: `${m.text} ${AFTER}` };
  if (m.label === "How we have done so far") return { ...m, text: m.text.replace("; 1 are over", "; 1 is over") };
  return m;
}
export type Part = { group: Group; lines: More[] };
/** The entries of moreOf(), each once, in five parts, with one line on the exchange's rule. Without a line for the card, the rule could not be read. */
export function partsOf(c: Card, more: readonly More[], rules: RuleLines | null | undefined, now: number): Part[] {
  const rule: More = { label: RULE_LABEL[kindOf(c)], text: rules?.[`${c.venue}|${c.id}`] ?? `We could not read the rule we hold just now. ${lookThere(c.venue)}` };
  return GROUPS.map((group) => ({ group, lines: [...more.filter((m) => (GROUP[m.label] ?? "The rules") === group).map((m) => easier(c, m, now)), ...(group === "The rules" ? [rule] : [])] }));
}
