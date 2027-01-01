// kpm159 (register 2026-12-31-kpm159-bet-card-rule): from a question, our chance with its range and the price now to a card, or to
// "no card" with one reason; how much; and in what state a card shown before stands now. Pure: no clock, store or network.
// card-b.ts works the limit and the amount out a second time, on its own.
import { legFee } from "../bets-strategy.ts";
import { openKind, PASSED, RULE, type CardKind, type Part } from "./kinds.ts";
import type { CoinFacts } from "../card1/ids.ts";
import type { LineFacts } from "../card2/ids.ts";
import type { WxFacts } from "../card13/ids.ts";

export type Side = "yes" | "no";
export type State = "BET" | "PRACTICE ONLY" | "PASS" | "DONE";
export type CardIn = {
  kind: string; venue: string; id: string;
  /** What hangs together: one game, whatever is asked of it and on which exchange. */
  eventKey: string; eventDay: string;
  /** In plain words, for each side: what must come true, and what to pick on the exchange. */
  what: Record<Side, string>; pick: Record<Side, string>; event: string;
  /** Our chance of yes, its range, and when it was made. */
  chance: number; low: number; high: number; chanceAt: string;
  bid: number | null; ask: number | null; bidSize: number | null; askSize: number | null; feeRate: number | null; priceAt: string | null;
  startsAt: string | null; /** Rough end of the event. */ endsAt: string | null;
  /** During a game: the score in words and when it was read. */
  score?: string | null; scoreAt?: string | null;
  /** card1: a bet on a coin's price. */
  coin?: CoinFacts;
  /** card2: a chance taken from the bookmakers. */
  line?: LineFacts;
  /** card13: a bet on the day's high. */
  weather?: WxFacts;
};
export type Practice = { shares: number; cost: number; win: number };
export type Card = {
  key: string; kind: CardKind; part: Part; state: State; stateWhy: string | null;
  venue: string; id: string; side: Side; eventKey: string; eventDay: string; event: string; what: string; pick: string;
  price: number; fee: number; feeRate: number | null; limit: number; resting: number; priceAt: string; chanceAt: string;
  /** For the side picked. */
  chance: number; near: number; far: number; room: number;
  startsAt: string | null; endsAt: string | null; score: string | null; scoreAt: string | null; goodUntil: string;
  practice: Practice; firstAt: string | null;
  /** card1: the coin's price when we looked, and between which prices the card holds. */
  coin?: CoinFacts;
  /** card2: the chance is the bookmakers', not ours. */
  line?: LineFacts;
  /** card13: which place, day and degrees, and what the official forecast said. */
  weather?: WxFacts;
  /** card11: the boards had a BUY on the same event when the card was made. */
  boardBuy?: boolean;
};
export type NoCard = { why: Why };
export type Why = keyof typeof WHY;
export const WHY = {
  kind: "This kind of bet may not have a card yet.",
  chance: "Our chance is too old.",
  noPrice: "Nobody is offering a price on both sides.",
  wide: "The buying and selling prices are too far apart.",
  oldPrice: "The price we hold is too old.",
  oldScore: "The score we hold is too old.",
  late: "It is too late: the game is about to start or has begun.",
  notYet: "The game has not begun.",
  tooDear: "The price is too high for what we think the chance is.",
  extreme: "The price is under 2 cents or over 95 cents.",
  thin: "Too few shares are for sale at this price.",
  sameEvent: "Another card is already on the same game.",
  eventFull: "The most for one game is already used.",
  dayFull: "The most for one day is already used.",
  small: "The amount would be less than one share.",
  hours: "Fewer than 8 or more than 24 hours are left. We make coin cards only in between.",
  still: "The coin would have to stand still for this one to hold.",
  early: "The game is more than a day away.",
  boardBuy: "The boards call this one a BUY. Its own test names no amount, so it gets no card.",
  oldLine: "The bookmakers' odds we hold are too old.",
  notCheap: "The best pick for this city costs more than 20 cents. Weather picks like that did not pass.",
  evening: "We make weather cards only in the evening before the day.",
  recordFull: "We can write down no more cards today, and show none that is not written down.",
} as const;

const MIN = 60_000, EPS = 1e-9;
const time = (x: string | null | undefined) => { const t = Date.parse(x ?? ""); return Number.isFinite(t) ? t : null; };
const iso = (t: number) => new Date(t).toISOString();
/** The fee a share in an order of n: the dearer of the standard and the listed rate. */
export const feeOf = (venue: string, price: number, rate: number | null, n = 100) => Math.max(legFee(venue, price, rate, n), legFee(venue, price, null, n));

/** The highest whole cent at which the near end still leaves the room the rule asks for; null when there is none. */
export function limitOf(near: number, venue: string, rate: number | null): number | null {
  for (let c = Math.round(RULE.highest * 100); c >= Math.round(RULE.lowest * 100); c--) {
    const p = c / 100;
    if (near - p - feeOf(venue, p, rate) >= RULE.room - EPS) return p;
  }
  return null;
}
export const partOf = (kind: CardKind, price: number): Part => (price <= RULE.longShotTo + EPS ? openKind(kind)!.longShot : openKind(kind)!.part);

/** What an order of n shares costs with its fee, to the cent, rounded up. */
export const orderCost = (venue: string, price: number, rate: number | null, n: number) => (n > 0 ? Math.ceil((n * price + n * feeOf(venue, price, rate, n)) * 100 - 1e-6) / 100 : 0);

export type Left = { event: number; day: number; /** what is left of a visitor's loss limit */ loss?: number };
/** How much: a quarter of the Kelly amount from the near end at the real cost, inside every cap, in whole shares. `left` in dollars. */
export function amountOf(c: { venue: string; price: number; feeRate: number | null; near: number; resting: number }, budget: number, left: Left): Practice {
  const none = { shares: 0, cost: 0, win: 0 };
  if (!(budget > 0) || !Number.isFinite(budget)) return none;
  const cost = c.price + feeOf(c.venue, c.price, c.feeRate), kelly = (c.near - cost) / (1 - cost);
  if (!(kelly > 0)) return none;
  const cap = c.price <= RULE.longShotTo + EPS ? RULE.perLongShot : RULE.perBet;
  const dollars = Math.min(budget * kelly * RULE.kellyPart, budget * cap, left.event, left.day, left.loss ?? Infinity);
  let n = Math.min(Math.floor(dollars / c.price + EPS), Math.floor(c.resting));
  while (n > 0 && orderCost(c.venue, c.price, c.feeRate, n) > dollars + EPS) n--;
  if (!(n > 0)) return none;
  const paid = orderCost(c.venue, c.price, c.feeRate, n);
  return { shares: n, cost: paid, win: Math.round((n - paid) * 100) / 100 };
}
export const fullLeft = (budget: number): Left => ({ event: budget * RULE.perEvent, day: budget * RULE.perDay });

/** One question to one card, before the caps for the game and the day. */
export function cardOf(x: CardIn, now: number): { card: Card } | NoCard {
  const k = openKind(x.kind);
  if (!k) return { why: "kind" };
  const start = time(x.startsAt), chanceAt = time(x.chanceAt), priceAt = time(x.priceAt), scoreAt = time(x.scoreAt);
  if (k.live ? start == null || now < start : start == null || now >= start - RULE.beforeStartMin * MIN) return { why: k.live ? "notYet" : "late" };
  if (k.live && time(x.endsAt) != null && now >= time(x.endsAt)!) return { why: "late" };
  if (chanceAt == null || now - chanceAt > RULE.chanceMin * MIN || !(x.low <= x.chance && x.chance <= x.high && x.low >= 0 && x.high <= 1)) return { why: "chance" };
  if (k.live && (scoreAt == null || now - scoreAt > RULE.scoreMin * MIN)) return { why: "oldScore" };
  const { bid, ask } = x;
  if (bid == null || ask == null || !(bid > 0) || !(ask < 1) || ask < bid) return { why: "noPrice" };
  if (ask - bid > RULE.spread + EPS) return { why: "wide" };
  if (priceAt == null || now - priceAt > (k.live ? RULE.livePriceMin : RULE.priceMin) * MIN || (k.live && Math.abs(priceAt - scoreAt!) > RULE.apartMin * MIN)) return { why: "oldPrice" };
  const sides = (["yes", "no"] as const).map((side) => {
    const price = Math.round((side === "yes" ? ask : 1 - bid) * 1e6) / 1e6, near = side === "yes" ? x.low : 1 - x.high, far = side === "yes" ? x.high : 1 - x.low;
    const fee = feeOf(x.venue, price, x.feeRate);
    return { side, price, near, far, fee, room: near - price - fee, limit: limitOf(near, x.venue, x.feeRate), chance: side === "yes" ? x.chance : 1 - x.chance, resting: Math.floor((side === "yes" ? x.askSize : x.bidSize) ?? 0) };
  });
  const s = sides[0].room >= sides[1].room ? sides[0] : sides[1];
  if (s.price < RULE.lowest - EPS || s.price > RULE.highest + EPS) return { why: "extreme" };
  if (s.limit == null || s.price > s.limit + EPS) return { why: "tooDear" };
  // The boards' own rule: $25 must fit at the price; a size not listed is not enough.
  if (s.resting < Math.ceil(25 / s.price)) return { why: "thin" };
  const part = partOf(k.kind, s.price), practice = amountOf({ venue: x.venue, price: s.price, feeRate: x.feeRate, near: s.near, resting: s.resting }, RULE.practice, fullLeft(RULE.practice));
  if (!practice.shares) return { why: "small" };
  const goodUntil = Math.min(priceAt + RULE.priceMin * MIN, chanceAt + RULE.chanceMin * MIN, k.live ? scoreAt! + RULE.scoreMin * MIN : start! - RULE.beforeStartMin * MIN);
  return { card: {
    key: `${x.venue}|${x.id}|${s.side}|${k.kind}`, kind: k.kind, part, state: PASSED[part] ? "BET" : "PRACTICE ONLY", stateWhy: null,
    venue: x.venue, id: x.id, side: s.side, eventKey: x.eventKey, eventDay: x.eventDay, event: x.event, what: x.what[s.side], pick: x.pick[s.side],
    price: s.price, fee: s.fee, feeRate: x.feeRate, limit: s.limit, resting: s.resting, priceAt: iso(priceAt), chanceAt: iso(chanceAt), chance: s.chance, near: s.near, far: s.far, room: s.room,
    startsAt: x.startsAt, endsAt: x.endsAt, score: x.score ?? null, scoreAt: k.live ? iso(scoreAt!) : null, goodUntil: iso(goodUntil), practice, firstAt: null,
  } };
}

export type Maker = (x: CardIn, now: number) => { card: Card } | NoCard;
export type Shown = { key: string; eventKey: string; cost: number; shares: number; win: number; firstAt: string; /** first shown on today's New York day */ today: boolean };
/** All questions to the cards of this moment: one a game, inside the caps, a card shown before first and at its first amount. */
export function chooseCards(list: readonly CardIn[], had: readonly Shown[], now: number, make: Maker = cardOf, full: Left = fullLeft(RULE.practice)): { cards: Card[]; none: Record<string, Partial<Record<Why, number>>> } {
  const none: Record<string, Partial<Record<Why, number>>> = {}, before = new Map(had.map((h) => [h.key, h]));
  const no = (kind: string, why: Why) => { const o = (none[kind] ??= {}); o[why] = (o[why] ?? 0) + 1; };
  const made: Card[] = [];
  for (const x of list) { const r = make(x, now); if ("card" in r) made.push(r.card); else no(x.kind, r.why); }
  made.sort((a, b) => Number(before.has(b.key)) - Number(before.has(a.key)) || b.room - a.room || (a.key < b.key ? -1 : 1));
  const used = new Map<string, number>(), taken = new Set<string>(), cards: Card[] = [];
  let day = 0;
  for (const h of had) { used.set(h.eventKey, (used.get(h.eventKey) ?? 0) + h.cost); if (h.today) day += h.cost; }
  for (const c of made) {
    if (taken.has(c.eventKey)) { no(c.kind, "sameEvent"); continue; }
    const h = before.get(c.key);
    if (h) { taken.add(c.eventKey); cards.push({ ...c, practice: { shares: h.shares, cost: h.cost, win: h.win }, firstAt: h.firstAt }); continue; }
    const left = { event: full.event - (used.get(c.eventKey) ?? 0), day: full.day - day };
    const practice = amountOf(c, RULE.practice, left);
    if (!practice.shares) { no(c.kind, left.day < left.event ? "dayFull" : "eventFull"); continue; }
    taken.add(c.eventKey);
    used.set(c.eventKey, (used.get(c.eventKey) ?? 0) + practice.cost);
    day += practice.cost;
    cards.push({ ...c, practice });
  }
  return { cards, none };
}

export const PICK_RIGHT = "The pick was right.", PICK_WRONG = "The pick was wrong.";
/**
 * A card shown before, as it stands now. `fresh`: what the same question gives now. `resultOn`: the day other running tests
 * let go of the contract. `won`: the stored result, or null; it is looked at only once that day has come and our own judge has read.
 */
export function laterState(c: Card, now: number, fresh: CardIn | null, resultOn: string, free: boolean, won: boolean | null, make: Maker = cardOf): Card {
  // card47: a game that starts later than we first read goes by its new times, where the question still stands.
  if (fresh) c = { ...c, startsAt: fresh.startsAt ?? c.startsAt, endsAt: fresh.endsAt ?? c.endsAt };
  const as = (state: State, stateWhy: string): Card => ({ ...c, state, stateWhy });
  const end = time(c.endsAt), start = time(c.startsAt), live = openKind(c.kind)?.live === true;
  if (end != null && now >= end) {
    if (!free || won == null) return as("DONE", free ? "Over. No result is stored yet." : `Over. On ${dayWords(resultOn)} we will show how these cards did.`);
    return as("DONE", won ? PICK_RIGHT : PICK_WRONG);
  }
  if (!live && start != null && now >= start - RULE.beforeStartMin * MIN) return as("PASS", "Too late: the game is starting or has begun.");
  if (fresh) {
    const r = make(fresh, now);
    if ("why" in r) return as("PASS", r.why === "tooDear" ? "The price is now too high." : r.why === "hours" ? "Too late: under 8 hours are left, and coins move too fast." : WHY[r.why]);
    if (r.card.side !== c.side) return as("PASS", "Our view has changed.");
    return c; // card47: looked at again just now and it holds, so the old price's age says nothing
  }
  if (now >= Date.parse(c.goodUntil)) return as("PASS", live ? "The score may have changed since." : "The price we hold is too old.");
  return c;
}
/** card47: a card beside a newer stored quote: it can only turn to PASS, for a price above the limit or when nobody sells this side any more. */
export function atQuote(c: Card, q: { at: string; bid: number | null; ask: number | null } | undefined): Card {
  if (!q || !(Date.parse(q.at) > Date.parse(c.priceAt))) return c;
  const price = c.side === "yes" ? q.ask : q.bid == null ? null : 1 - q.bid;
  if (price == null || !(price > 0) || price >= 1) return { ...c, state: "PASS", stateWhy: WHY.noPrice };
  return price > c.limit + EPS ? { ...c, state: "PASS", stateWhy: "The price is now too high." } : c;
}
/** card47: a card shown before is told of until a day after its own end, however long before that it was first shown. */
export const stillTold = (c: Pick<Card, "firstAt" | "priceAt" | "endsAt">, now: number, hours = 36): boolean => now < Math.max(Date.parse(c.firstAt ?? c.priceAt) + hours * 60 * MIN, (time(c.endsAt) ?? 0) + 24 * 60 * MIN);
/** card47: a card that is not among the cards made now never leaves without a word, and says what is true: another one stands on its game only where this bet was looked at again and held. */
export const putAside = (c: Card, looked: boolean): Card => (c.state === "BET" || c.state === "PRACTICE ONLY" ? { ...c, state: "PASS", stateWhy: looked ? "Another card took its place." : "We could not check it again." } : c);
export const dayWords = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });

/** The "Big payouts" view: at least three times the cost back, the most room at the near end first. */
export const pays = (c: Pick<Card, "price" | "fee">) => 1 / (c.price + c.fee);
export const bigPayouts = (cards: readonly Card[]) => cards.filter((c) => pays(c) >= RULE.payout - EPS).sort((a, b) => b.room - a.room);
