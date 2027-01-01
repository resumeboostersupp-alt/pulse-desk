// card33 (with card32): how a bet ends, in plain words: what a card says while it is open, once its time is up, and once a result may be
// told. A result is told only where laterState() already gave one, so never before the day of that kind's count; until then the card says
// so and gives both sums. The four lines of a card are not touched. Shown only while the switch is on (ends.server.ts). Pure.
import { judgeDay } from "../card29/list.ts";
import { RULE_LABEL, kindOf, lookThere, VENUE_NAME, type RuleLines } from "../card20/card-words.ts";
import { endWords } from "../card20/when.ts";
import { dayWords, PICK_RIGHT, PICK_WRONG, type Card } from "../kpm157/card.ts";
import { PASSED } from "../kpm157/kinds.ts";
import { usd, type More } from "../kpm157/words.ts";

/** held: the day of the count has not come, so nobody looked. none: no right or wrong is stored: not decided yet, or a part was paid back. */
export type End = "right" | "wrong" | "held" | "none";
export function endOf(c: Card, now: number): End | null {
  if (c.state !== "DONE") return null;
  if (c.stateWhy === PICK_RIGHT) return "right";
  if (c.stateWhy === PICK_WRONG) return "wrong";
  return new Date(now).toISOString().slice(0, 10) < judgeDay(c) ? "held" : "none";
}
const isGame = (c: Card) => kindOf(c) === "game";
/** A game's end is our guess from the planned start, so it is never said to have been played. */
const timeUp = (c: Card) => (c.weather ? "The day is over" : c.coin ? "The time is up" : "It should be over by now");
const sums = (c: Card) => `If the pick was right, it won ${usd(c.practice.win)}. If it was wrong, it lost ${usd(c.practice.cost)}. If the exchange paid a part back, it is something in between.`;

/** Beside the word DONE; null for every other state, whose own note stays. */
export function doneNote(c: Card, now: number): string | null {
  const on = VENUE_NAME(c.venue);
  switch (endOf(c, now)) {
    case "right": return `The pick was right. The practice bet won ${usd(c.practice.win)} of made-up money, after the fee.`;
    case "wrong": return `The pick was wrong. The practice bet lost all ${usd(c.practice.cost)} of its made-up money, fee included.`;
    case "held": return `${timeUp(c)}. We have not looked yet if the pick was right. ${on} shows that, once it is decided.`;
    case "none": return `${timeUp(c)}. We have no right or wrong for it yet. ${on} shows that, once it is decided.`;
    default: return null;
  }
}

const NOTHING_LEFT = "Nothing. It was only practice, so there is no money to collect.";
/** The line on the exchange's rule, with what 50 cents a share would mean for this practice bet. */
export function ruleMore(c: Card, rules: RuleLines | null | undefined): More {
  const held = rules?.[`${c.venue}|${c.id}`] ?? `We could not read the rule we hold just now. ${lookThere(c.venue)}`;
  const text = held.replace("Overtime: it counts.", "Overtime: what happens in it counts.").replace("Overtime: it does not count.", "Overtime: what happens in it does not count.").replaceAll("a share pays 50¢, on both sides.", "a share pays 50¢, whichever side you picked.");
  const half = text.replace(/a share pays 50¢, whichever side you picked\.\)?/, (s) => `${s} The practice bet then gets ${usd(c.practice.shares / 2)} back. It cost ${usd(c.practice.cost)}.`);
  return { label: RULE_LABEL[kindOf(c)], text: c.state === "DONE" ? half.replace(/(Read the full rule on [^.]+?) first\./g, "$1.") : half };
}
/** First behind "Show me more": what happens next, or what happened, and what is left to do. */
export function endMore(c: Card, now: number): More[] {
  const on = VENUE_NAME(c.venue), end = endOf(c, now), t = Date.parse(c.endsAt ?? ""), a = c.practice;
  const real = PASSED[c.part] ? ` Did you put real money on it? Then look at your account on ${on}.` : "";
  if (!end) {
    const when = Number.isFinite(t) && t > now ? `It ends ${endWords(t, now, isGame(c))}.${isGame(c) ? " That is our guess." : ""}` : "It ends when the game is over.";
    if (c.state === "PASS") return [{ label: "What happens next", text: `Did you write nothing down? Then you made no bet, and you lose $0. Did you make the practice bet before? Then it goes on. ${when} If the pick is right, you win ${usd(a.win)} of made-up money. If it is wrong, you lose ${usd(a.cost)} of it.` }];
    return [{ label: "What happens next", text: `Write the practice bet down now, or leave it. Then you only wait. ${when} After that, this card says DONE for a day or so, and ${on} shows how it ended.${real}` }];
  }
  if (end === "right" || end === "wrong") return [
    { label: "What happened to the practice bet", text: end === "right" ? `It cost ${usd(a.cost)} and paid ${usd(a.shares)}. So it won ${usd(a.win)}, with the fee taken off.` : `It cost ${usd(a.cost)} with the fee, and paid $0. So it lost ${usd(a.cost)}.` },
    { label: "What is left to do", text: NOTHING_LEFT + real },
  ];
  return [
    { label: "What happened to the practice bet", text: `${end === "held" ? "We have not looked yet." : "We do not know yet."} ${sums(c)} The fee is counted in.` },
    { label: "What is left to do", text: `${NOTHING_LEFT} To know how it ended, look at this bet on ${on}.${real}` },
    end === "held" ? { label: "Why we have not looked", text: `A test is running. We look at the results of all these cards once, on ${dayWords(judgeDay(c))}, and at none before. This card leaves the page within a day or so.` }
      : { label: "Why there is no right or wrong", text: `${on} may not have decided yet. Or it paid back a part of the money, and then there is no right or wrong.` },
    ...(isGame(c) ? [{ label: "If the game was not played", text: "We guess the end from the planned start. We do not check here if the game was played. If it was moved or called off, look at the next line." }] : []),
  ];
}
/** What a card that is over no longer needs: it is about picking, waiting, or both ways it could have gone. */
const ONLY_BEFORE: ReadonlySet<string> = new Set(["If you are wrong", "If you are right", "Big payout, small chance", "How sure are we", "What it rests on", "When we looked", "When it is decided", "How long your money is tied up", "What would change our mind"]);
/** Everything behind "Show me more" while the switch is on: the end first, then the rule, then the rest. */
export const withEnd = (c: Card, more: readonly More[], rules: RuleLines | null | undefined, now: number): { first: More[]; rule: More; rest: More[] } =>
  ({ first: endMore(c, now), rule: ruleMore(c, rules), rest: c.state === "DONE" ? more.filter((m) => !ONLY_BEFORE.has(m.label)) : [...more] });

// Three places of the list that card29's readers stopped at. The state word itself stays.
export const LEAVE_IT = "Leave this one";
export const PAYS_BIG = "Could pay 3 times the cost, but loses more often";
/** "Pay up to 54¢. Practice, buy nothing: $3.11 of a made-up $100." said so that "pay" and "buy nothing" do not clash. */
export const payEasy = (pay: string): string => pay.replace(/^Pay up to ([\d.]+¢)\./, "The most a share may cost: $1.").replace(/Practice, buy nothing: (\$[\d.]+) of a made-up \$(\d+)\./, "Only practice, so buy nothing: write down $1 of a made-up $$$2.");
