// card44 (with card37 to 41): the words of "Find an old card" and "How is the made-up $100 doing?". Before a kind's own day the second
// says how many cards there are, on which day we look and why we wait, and nothing else: RecordLine holds no sum until then. Pure.
import { VENUE_NAME } from "../card20/card-words.ts";
import { dayWords } from "../kpm157/card.ts";
import { cents, clock, usd } from "../kpm157/words.ts";
import { groupKind, groupOf, type Group } from "./ids.ts";
import { standing, type Old, type Turn } from "./keep.ts";

export const FIND_TITLE = "Find an old card";
export const FIND_ABOUT = "Every card we ever showed stays here, the newest first. That includes cards we took back. Each opens as it was first shown. We never change those words.";
export const NONE_KEPT = "No old card yet.", NONE_FOUND = "No card fits. Try another day or another kind.";
export const NOT_KEPT = "We did not keep this part for this card. We began to keep it later.";
export const MORE_TITLE = "What stood behind \"Show me more\"";

const yearClock = (iso: string) => `${new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric" })}, ${new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })}`;
/** "As shown on January 3, 2027, 6:05 PM (New York)" */
export const shownAt = (x: Pick<Old, "firstAt">): string => `As shown on ${yearClock(x.firstAt)} (New York)`;
const NOW: Record<ReturnType<typeof standing>, string> = { open: "Still open when we last looked", back: "Taken back", over: "Time is up" };
export const standsNow = (x: Pick<Old, "endsAt" | "turns">, now: number): string => NOW[standing(x, now)];
/** So that nobody takes an old card for a new one. */
export const oldNote = (x: Pick<Old, "endsAt" | "turns">, now: number): string => (standing(x, now) === "open" ? "These are the first words of this card. Use the card above, not this one: the price may have changed." : "This is an old card. Do not use it now.");

export const CHANGED_TITLE = "What changed later", NO_CHANGE = "Nothing that we saw.";
export function turnWords(t: Turn): string {
  if (t.is === "open") return `The card was open at a price of ${cents(t.price)}. It said to pay up to ${cents(t.limit)}.`;
  if (t.is === "back") return `We took the card back. ${t.why}`;
  return "The time of the card was up.";
}
export const turnClock = (t: Turn): string => clock(t.at).replace(" New York time", "");

export const ENDED_TITLE = "Did it win?";
/** Never right or wrong: single cards are not looked up here, before or after the day. */
export function endedWords(x: Pick<Old, "kind" | "unitDay" | "venue">, today: string): string {
  const k = groupKind(groupOf(x.kind)), on = k.parts[0].on, where = `${VENUE_NAME(x.venue)} shows how this bet ended, or if it was called off.`;
  if (x.unitDay != null && x.unitDay > k.parts[0].by) return `We do not say. This card came after the last day of its test, so no test counts it. ${where}`;
  return today < on ? `We have not looked. We check all cards of this kind once, on ${dayWords(on)}. ${where}` : `We checked all cards of this kind together, not one by one on this page. Look under "${RECORD_TITLE}". ${where}`;
}

export const RECORD_TITLE = "How is the made-up $100 doing?";
export const WAIT = { lead: "We do not know yet, and nobody has looked.", why: "We wait on purpose. Say we looked every day. Then we could stop on a lucky day and call it a success. So we look at each kind once, on a day we chose before the first card. Until then we show no wins, no losses and no sum." } as const;
export const OWN_100 = "Each kind of card has its own made-up $100. No real money is in it.";
export const ON_THE_DAY_TITLE = "What will you see on that day?";
export const ON_THE_DAY: readonly string[] = [
  "How much of the $100 is left, and how low it went on the way.",
  "How the same cards did with $1 on each. That shows if our amounts helped.",
  "How many cards came true, and how many had to come true to get the money back.",
  "A card that lost by a little still counts as a loss.",
  "Good or bad, we show it.",
];

/** One bet type of a kind, as the judge wrote it on the day. */
export type PartSaid = { name: string; verdict: "passed" | "did not pass" | "too few"; counted: number; came: number | null; needed: number | null };
/** What the judge wrote of a whole kind. */
export type KindSaid = { readOn: string; end: number; worstFall: number; goneOn: string | null; oneDollar: number; points: Array<[string, number]>; counted: number; left: number; parts: PartSaid[] };
export type RecordLine = { id: Group; name: string; on: string; cards: number; late: number; /** the day has come, and the judge has not written yet */ due: boolean; said: KindSaid | null };

/** For a kind whose day has not come, or whose answer is not written yet: a count and a day. */
export function waitWords(l: RecordLine): string {
  const n = l.cards === 0 ? "No card yet." : `${l.cards.toLocaleString("en-US")} ${l.cards === 1 ? "card" : "cards"} so far.`;
  const late = l.late > 0 ? ` ${l.late.toLocaleString("en-US")} of them came too late for this test and will not count.` : "";
  return l.due ? `${n}${late} The day to look was ${dayWords(l.on)}. The answer is not here yet.` : `${n}${late} We look on ${dayWords(l.on)}.`;
}
const money = (x: number) => usd(Math.round(Math.abs(x) * 100) / 100);
const inHundred = (x: number) => Math.round(x * 100);
const moved = (x: number) => (Math.abs(x) < 0.005 ? "neither won nor lost" : x > 0 ? `won ${money(x)}` : `lost ${money(x)}`);
/** On the day: the judge's own figures in words, a loss as plainly as a win. */
export function saidWords(k: KindSaid): string[] {
  if (k.counted === 0) return [`We looked on ${dayWords(k.readOn)}. No card had an answer that counts, so there is no sum.`, ...leftWords(k)];
  return [
    `We looked on ${dayWords(k.readOn)}. ${k.counted === 1 ? "1 card counts" : `${k.counted.toLocaleString("en-US")} cards count`}. The made-up $100 ${k.end < 0 ? `was all lost, and ${money(k.end)} more` : `ended at ${money(k.end)}`}. So it ${moved(k.end - 100)}.`,
    k.goneOn ? `The $100 was used up on ${dayWords(k.goneOn)}. After that we only went on counting.` : k.worstFall < 0.005 ? "It never fell on the way." : `On the way it once fell by ${money(k.worstFall)} from its highest point.`,
    `With $1 on each card instead, the same cards ${moved(k.oneDollar)} in all.`,
    ...leftWords(k),
  ];
}
const leftWords = (k: KindSaid) => (k.left ? [`${k.left === 1 ? "1 card is" : `${k.left.toLocaleString("en-US")} cards are`} left out: a tie, a game called off, or no answer.`] : []);
export function partWords(p: PartSaid): string {
  const so = p.verdict === "passed" ? "It passed its test. That is no promise." : p.verdict === "too few" ? "Too few cards to tell if it is good or bad." : "It did not pass its test.";
  return p.counted === 0 || p.came == null || p.needed == null ? `No card counts. ${so}` : `${inHundred(p.came)} in 100 came true. To get the money back, about ${Math.ceil(p.needed * 100 - 1e-6)} in 100 had to. ${so}`;
}
/** Close ones, always both ways. Used by no page yet: nothing stored says how close a bet was. */
export const nearWords = (n: { lost: number; won: number }): string => `${n.lost} ${n.lost === 1 ? "loss was" : "losses were"} close, and so ${n.won === 1 ? "was 1 win" : `were ${n.won} wins`}. A close loss costs as much as any other.`;
