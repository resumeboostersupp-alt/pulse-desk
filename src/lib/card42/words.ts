// card42: the few words under the cards: "When will we know?". One line a kind, in order of the day. The words may name a count, how
// many are needed, the day and what each answer would change, and nothing else: they are made from Pace, which holds no result. Pure.
import { dayWords } from "../kpm157/card.ts";
import { byDay, dayOf, KINDS, type Kind, type KindId } from "./kinds.ts";
import { paceOf, type Count, type Pace } from "./pace.ts";
import type { FeeId, FeeLine } from "../kpm180/after-fees.ts";

export type Held = { on: Partial<Record<KindId, string | null>>; counts: Record<string, Count> };
export type Line = { id: KindId | FeeId; name: string; day: string; text: string };
export type WhenView = { at: string; lead: string; cards: Line[]; others: Line[]; /** kpm180 */ othersMore?: string };

export const TITLE = "When will we know?";
export const ABOUT = "We do not know yet if any kind of card makes money. So real money stays at $0. We look at the results of each kind one time only, on its day. Until then we only count practice bets. A high or low count does not say if they win or lose.";
export const ENOUGH = "Enough bets does not mean a pass. It only means that we can check. We still wait for the day, so that nobody stops at a lucky moment.";
export const HAPPENS = "What happens on that day?";
/** What the entries say, for a kind that has cards. Every answer but the first leaves the card as it is. */
export const ANSWERS: ReadonlyArray<{ name: string; text: string }> = [
  { name: "It passed", text: "The practice bets of one bet type made money, and by more than luck often gives. The cards still do not change by themselves. The owner of this site must first allow it. Then new cards of that one bet type can say BET. You can see an amount for your own budget. You could still lose." },
  { name: "It did not pass", text: "No card of that bet type says BET. Real money stays at $0." },
  { name: "Too few bets", text: "We cannot tell if it is good or bad. No card says BET. Real money stays at $0. A later answer would need a new test, with new cards and a new day. None is planned yet." },
  { name: "The test was spoiled", text: "For example, a rule was changed halfway. Then the test does not count. Real money stays at $0." },
];
export const OTHERS = "Bets without a card";
export const OTHERS_ABOUT = "We test these too. They have no card and no amount, so they cannot say BET. A pass would not change that by itself.";

const none: Count = { cases: 0, days: 0, first: null };
export const countOf = (h: Held, part: string): Count => h.counts[part] ?? none;
const num = (n: number) => n.toLocaleString("en-US");
/** What the count allows to be said about its day. */
export function paceWords(p: Pace): string {
  switch (p.is) {
    case "due": return "The day has come. The answer is on the Tests page.";
    case "off": return "Switched off for now, so nothing is added.";
    case "none": case "early": return "It is too early to say if that will be enough.";
    case "enough": return p.aWeek === 0 ? "That is enough to check." : `If this pace holds, there are enough by ${dayWords(p.by)}.`;
    case "short": return "At this pace there will be too few on its day to tell anything.";
    case "cannot": return "There are not enough days left to reach that.";
  }
}
/** The part nearest to its number: the one that can be checked first. By count alone. */
export function nearest(k: Kind, h: Held) {
  const first = k.parts.filter((p) => p.on === dayOf(k));
  return first.reduce((a, b) => (countOf(h, b.part).cases > countOf(h, a.part).cases ? b : a));
}
export function lineOf(k: Kind, h: Held, today: string): Line {
  const p = nearest(k, h), c = countOf(h, p.part), pace = paceOf(p, c, k.season, h.on[k.id] ?? null, today), many = k.parts.filter((x) => x.on === p.on).length;
  const need = `${num(p.units)} ${k.unit} on ${p.days} or more days`;
  const text = pace.is === "due" ? paceWords(pace)
    : `${many > 1 ? `${many} bet types, each tested alone. Each needs ${need}. The one with the largest count has ${num(c.cases)} ${k.unit} so far.` : `It needs ${need}. So far: ${num(c.cases)}.`} ${paceWords(pace)}`;
  return { id: k.id, name: k.name, day: dayWords(p.on), text };
}
/** `held` null: no fresh count, and then the days alone are said. */
export function whenView(held: Held | null, at: string, today: string, /** kpm180: the lines of the tests that count every bet of a kind; made on the server */ fees: readonly FeeLine[] = [], more?: string): WhenView {
  const line = (k: Kind): Line => (held ? lineOf(k, held, today) : { id: k.id, name: k.name, day: dayWords(dayOf(k)), text: "We have no fresh count right now." });
  const ks = byDay(KINDS), cards = ks.filter((k) => k.sort === "cards"), next = cards.find((k) => dayOf(k) > today);
  const others = [...ks.filter((k) => k.sort !== "cards").map((k) => ({ on: dayOf(k), line: line(k) })), ...fees.map(({ on, ...l }): { on: string; line: Line } => ({ on, line: l }))];
  return {
    at,
    lead: next ? `The next kind of card to be checked is ${next.name}, on ${dayWords(dayOf(next))}. ${next === cards[0] ? "No card can say BET before that day. " : ""}First in line does not mean best.` : "Every kind has had its day.",
    cards: cards.map(line), others: others.map((x, i) => ({ ...x, i })).sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : a.i - b.i)).map((x) => x.line), ...(more ? { othersMore: more } : {}),
  };
}
