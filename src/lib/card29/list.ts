// card29 and card31: today's bets in one list, in the order they end: the state word, when the bet ends (marked within three hours), the
// pick, the most to pay and the amount. A card whose price went past its limit, or is too old to use, stands below the open ones and says so.
// Every figure is the card's own. Shown only while the switch is on (look.server.ts). Pure: the clock is handed in.
import { COIN_JUDGE, NY, nyDay } from "../card1/ids.ts";
import { checkFirst } from "../card1/words.ts";
import { LINE_JUDGE } from "../card2/ids.ts";
import { NBA_JUDGE } from "../card7/ids.ts";
import { endsIn, lookLine } from "../card11/look.ts";
import { WX_JUDGE } from "../card13/ids.ts";
import { hourWords } from "../card20/when.ts";
import { laterState, type Card, type Practice } from "../kpm157/card.ts";
import { isNba, JUDGE, openKind, RULE } from "../kpm157/kinds.ts";
import { cents, NOTHING, usd } from "../kpm157/words.ts";

/** Minutes: what counts as soon; how far apart two looks at a price are; how wrong a device's clock may be before the site's is used. */
export const LOOK = { soonMin: 180, againMin: 30, clockMin: 3, leaveShown: 3 } as const;
/** On the page's picture while the switch is on: the site's clock when it was made, and when we look again, in words. */
export type Look = { now: string; when: string };

/** The first sentence; where a card says BET, what the two words mean. */
export const firstWords = (open: readonly Pick<Card, "state">[]): string => (open.some((c) => c.state === "BET")
  ? "We place no bets. PRACTICE ONLY means $0 of real money. BET means that this kind made money in its test. It can still lose."
  : "We place no bets. Real money stays at $0: no kind of bet here has made money in a test yet.");

const MIN = 60_000, EPS = 1e-9;
const time = (x: string | null | undefined) => { const t = Date.parse(x ?? ""); return Number.isFinite(t) ? t : null; };
export const isOpen = (c: Pick<Card, "state">) => c.state === "BET" || c.state === "PRACTICE ONLY";
export const judgeDay = (c: Card) => (c.coin ? COIN_JUDGE : isNba(c.kind) ? NBA_JUDGE : c.weather ? WX_JUDGE : c.line ? LINE_JUDGE : JUDGE).on;
export const WX_LATE = "Too late: this card was only for the evening before that day.";

/** How far a device's clock is off, to be added to it; 0 where it is off by no more than the age of the picture explains. */
export const clockGap = (siteNow: string, deviceNow: number): number => { const t = time(siteNow), gap = t == null ? 0 : t - deviceNow; return Math.abs(gap) > LOOK.clockMin * MIN ? gap : 0; };
/** An open card as it stands at this minute: a page left open must not go on offering a card that has run out. It can only end a card. */
export function asOf(c: Card, now: number): Card {
  if (!isOpen(c)) return c;
  const x = laterState(c, now, null, judgeDay(c), false, null);
  return x.state === "PASS" && c.weather && x.stateWhy?.startsWith("Too late") ? { ...x, stateWhy: WX_LATE } : x;
}

const byEnd = (a: Card, b: Card) => { const x = time(a.endsAt) ?? Infinity, y = time(b.endsAt) ?? Infinity; return x === y ? 0 : x - y; };
/** Open cards, the soonest to end first; what a card pays, or its state, changes nothing. */
export const openByEnd = (cards: readonly Card[]): Card[] => cards.filter(isOpen).sort(byEnd);
/** The last moment our card can be used: before a game starts, else its end. */
const closes = (c: Card): number | null => { const start = time(c.startsAt); return openKind(c.kind)?.live !== true && start != null ? start - RULE.beforeStartMin * MIN : time(c.endsAt); };

const LEAVE: Readonly<Record<string, (c: Card) => string>> = {
  "The price is now too high.": (c) => `Do not pick it now: a share costs more than ${cents(c.limit)}, the most to pay.`,
  "The price we hold is too old.": () => "Do not pick it now: the price we have is too old.",
  "The score may have changed since.": () => "Do not pick it now: the score may have changed.",
  "The score we hold is too old.": () => "Do not pick it now: the score we have is too old.",
};
/** Cards shown before that are still to be decided but not good now, for their price or its age, the soonest to end first. */
export const toLeave = (cards: readonly Card[], now: number): Card[] =>
  cards.filter((c) => c.state === "PASS" && c.stateWhy != null && c.stateWhy in LEAVE && (closes(c) ?? Infinity) > now).sort(byEnd);

export type Row = { state: Card["state"]; soon: boolean; ends: string; pick: string; /** the most to pay and the amount; null on a card to leave */ pay: string | null; note: string | null };
const isSoon = (c: Card, now: number) => { const t = time(c.endsAt); return t != null && t - now <= LOOK.soonMin * MIN + EPS; };
/** card11's words, but in half hours from two to four hours, so that "about 3 hours" never stands on both sides of the mark. */
function inWords(c: Card, t: number, now: number): string {
  const min = (t - now) / MIN, about = c.coin ? "" : "about ";
  if (min < 90 || min >= 240) return endsIn(c, now);
  if (min < 120) return `ends in ${about}${Math.round(min / 10) * 10} minutes`;
  const half = Math.round(min / 30);
  if (min > LOOK.soonMin && min < LOOK.soonMin + 30) return "ends in a little over 3 hours";
  return `ends in about ${Math.floor(half / 2)}${half % 2 ? " and a half" : ""} hours`;
}
/** "ends in about 4 hours (11:02 PM ET)"; with the weekday where that is another day in New York. */
export function endsWords(c: Card, now: number): string {
  const t = time(c.endsAt);
  if (t == null || t - now < 10 * MIN) return endsIn(c, now);
  const day = nyDay(t - 1) === nyDay(now) ? "" : `${new Date(t - 1).toLocaleDateString("en-US", { timeZone: NY, weekday: "long" })} `;
  return `${inWords(c, t, now)} (${day}${hourWords(t)} ET)`;
}
const soonWords = (c: Card, now: number) => endsWords(c, now).replace(/^ends /, "Ends soon: ");
/** What to put on it: made-up money on a practice card; on a BET the visitor's own amount, worked out on the device. */
export const amountWords = (c: Card, mine: Practice | null): string =>
  c.state !== "BET" ? `Practice, buy nothing: ${usd(c.practice.cost)} of a made-up $${RULE.practice}.` : mine == null ? "Real money: type your budget below to see how much." : mine.shares > 0 ? `Real money: ${usd(mine.cost)} at most.` : "Real money: $0, your limits leave no room.";
/** Said where the card runs out before a new look at its price is sure to come. */
export function lastLook(c: Card, now: number): string | null {
  const t = closes(c);
  if (t == null || t - now > LOOK.againMin * MIN) return null;
  return t === time(c.endsAt) ? "Look at the price yourself: it may end before we look again." : c.weather ? "Look at the price yourself: time may run out before we look again." : "Look at the price yourself: the game may start before we look again.";
}
export function rowOf(c: Card, now: number, mine: Practice | null = null): Row {
  const l = lookLine(c, now), open = isOpen(c), soon = open && isSoon(c, now);
  const note = open ? [c.score ? `Only while the score is ${c.score}.` : c.coin ? checkFirst(c.coin).replace(/^Check first: (.+) must be (.+) now\..*$/, "Only while $1 is $2.") : null, lastLook(c, now)].filter(Boolean).join(" ") || null : (LEAVE[c.stateWhy ?? ""]?.(c) ?? c.stateWhy);
  return { state: c.state, soon, ends: soon ? soonWords(c, now) : endsWords(c, now), pick: l.pick.replace(`Pick ${c.pick}:`, () => `${open ? "Pick" : "We had said"} ${c.pick} on ${c.venue === "polymarket" ? "Polymarket" : "Kalshi"}:`), pay: open ? `${l.pay} ${amountWords(c, mine)}` : null, note };
}
export const titleOf = (open: number, leave: number): string => `${open} open now${open > 1 ? ", the soonest to end first" : ""}${leave ? `. Below ${open > 1 ? "them" : "it"}: ${leave} not to pick now` : ""}`;
/** One open card and nothing beside it: the card stands right below, so there is no row. */
export const oneWords = (c: Card, now: number): string => `1 open now. It ${endsWords(c, now)}.${isSoon(c, now) ? " That is soon." : ""}${lastLook(c, now) ? ` ${lastLook(c, now)}` : ""}`;
export const noneWords = (look: Look): string => `${NOTHING}. ${look.when}`;
export const elsewhereWords = (n: number, other: string): string => `There ${n === 1 ? "is 1 open bet" : `are ${n} open bets`} on our ${other} page.`;
export const WHY_NONE = "Why is there nothing?";
