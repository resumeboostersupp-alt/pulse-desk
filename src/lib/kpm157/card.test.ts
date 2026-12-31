// kpm159: the card maker on made-up questions: the limit, the caps, the states, and two programs that agree.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { amountB, limitB } from "./card-b.ts";
import { amountOf, bigPayouts, cardOf, chooseCards, feeOf, fullLeft, laterState, limitOf, type Card, type CardIn } from "./card.ts";
import { dayAmounts } from "../card20/day.ts";
import { CARDS_ID, CARD_RULE_ID, CLOSED, JUDGE, OPEN, PASSED, RULE } from "./kinds.ts";
import { madeUp, madeUpLive, T0 } from "./made-up.ts";

const made = (x: CardIn, now = T0): Card => { const r = cardOf(x, now); assert.ok("card" in r, JSON.stringify(r)); return r.card; };
const why = (x: CardIn, now = T0) => { const r = cardOf(x, now); return "why" in r ? r.why : null; };
const min = (m: number) => new Date(T0 + m * 60_000).toISOString();

test("a card: the limit comes from the near end after the fee, never from the middle, and the amount stays small", () => {
  const c = made(madeUp());
  assert.deepEqual([c.state, c.side, c.price, c.limit, c.part], ["PRACTICE ONLY", "yes", 0.5, 0.54, "spread-before"]);
  assert.ok(0.58 - c.limit - feeOf("kalshi", c.limit, null) >= RULE.room - 1e-9);
  assert.ok(0.58 - (c.limit + 0.01) - feeOf("kalshi", c.limit + 0.01, null) < RULE.room);
  assert.equal(limitOf(0.58, "kalshi", null), made(madeUp({ chance: 0.73 })).limit, "another middle, the same near end, the same limit");
  assert.ok(c.practice.cost > 0 && c.practice.cost <= 5);
  assert.equal(Math.round((c.practice.cost + c.practice.win) * 100), c.practice.shares * 100);
});

test("the NO side: priced at one less the bid, from the far end of the range", () => {
  const c = made(madeUp({ chance: 0.3, low: 0.22, high: 0.38, bid: 0.5, ask: 0.52, bidSize: 400 }));
  assert.deepEqual([c.side, c.price, c.pick, c.resting, Math.round(c.near * 100)], ["no", 0.5, "NO", 400, 62]);
});

test("every reason for no card", () => {
  assert.equal(why(madeUp({ kind: "weather" })), "kind");
  assert.equal(why(madeUp({ ask: 0.55, bid: 0.53 })), "tooDear", "the gap is gone one cent above the limit");
  assert.equal(why(madeUp({ ask: 0.54, bid: 0.52 })), null, "and still there at the limit");
  assert.equal(why(madeUp({ priceAt: min(-46) })), "oldPrice");
  assert.equal(why(madeUp({ priceAt: null })), "oldPrice");
  assert.equal(why(madeUp({ chanceAt: min(-61) })), "chance");
  assert.equal(why(madeUp({ bid: null })), "noPrice");
  assert.equal(why(madeUp({ bid: 0.39 })), "wide");
  assert.equal(why(madeUp({ askSize: 12 })), "thin", "a tiny book");
  assert.equal(why(madeUp({ askSize: null })), "thin", "a size not listed is not enough");
  assert.equal(why(madeUp({ startsAt: min(9) })), "late");
  assert.equal(why(madeUp({ chance: 0.05, low: 0.045, high: 0.08, bid: 0.005, ask: 0.01, askSize: 9000 })), "extreme");
  assert.equal(why(madeUpLive({ startsAt: min(5) })), "notYet");
  assert.equal(why(madeUpLive({ scoreAt: min(-11) })), "oldScore");
  assert.equal(why(madeUpLive({ priceAt: min(-21) })), "oldPrice");
  assert.equal(why(madeUpLive({ priceAt: min(-19), scoreAt: min(-1) })), "oldPrice", "price and score must be of one moment");
  assert.equal(why(madeUpLive()), null);
});

test("five bets on one game are one card, and a game or a day is never filled past its cap", () => {
  const five = Array.from({ length: 5 }, (_, i) => madeUp({ id: `M-${i}`, ask: 0.5 - i / 100, bid: 0.44, venue: i % 2 ? "polymarket" : "kalshi" }));
  const one = chooseCards(five, [], T0);
  assert.deepEqual([one.cards.length, one.none["nhl-spread-before"].sameEvent], [1, 4]);
  assert.equal(one.cards[0].id, "M-4", "the one with the most room");
  const many = chooseCards(Array.from({ length: 12 }, (_, i) => madeUp({ id: `G-${i}`, eventKey: `NHL|g${i}`, ask: 0.4, bid: 0.38 })), [], T0);
  const spent = many.cards.reduce((a, c) => a + c.practice.cost, 0);
  assert.ok(spent <= 15 && many.cards.length >= 3 && many.cards.length < 12, `${spent}`);
  assert.ok((many.none["nhl-spread-before"].dayFull ?? 0) > 0);
  const c = one.cards[0], had = { key: c.key, eventKey: c.eventKey, cost: 5, shares: 10, win: 5, firstAt: min(-40), today: true };
  const again = chooseCards(five, [had], T0).cards;
  assert.deepEqual([again.length, again[0].practice.shares, again[0].firstAt], [1, 10, had.firstAt], "a card shown before keeps its first amount");
  assert.equal(chooseCards(five.slice(0, 4), [had], T0).cards.length, 0, "the game's cap is used up");
});

test("budget 0, a loss limit reached, and no amount without a pass", () => {
  const c = made(madeUp()), bet: Card = { ...c, state: "BET" };
  const visitorAmounts = (cards: Card[], budget: number, loss: number | null) => dayAmounts(cards, budget, loss, {}, T0).amounts;
  assert.deepEqual(amountOf(c, 0, fullLeft(0)), { shares: 0, cost: 0, win: 0 });
  assert.equal(visitorAmounts([c], 1000, null).size, 0, "a practice card never takes a visitor's money");
  assert.equal(visitorAmounts([bet], 0, null).get(c.key)!.shares, 0);
  assert.equal(visitorAmounts([bet], 1000, 0).get(c.key)!.shares, 0);
  assert.ok(visitorAmounts([bet], 1000, null).get(c.key)!.cost <= 50);
  assert.ok(visitorAmounts([bet], 1000, 7).get(c.key)!.cost <= 7);
  assert.ok(Object.values(PASSED).every((x) => x === null), "no kind has passed: a pass needs its own entry");
});

test("long shots are their own part with a smaller cap; big payouts are ordered by room, not by payout", () => {
  const long = made(madeUp({ id: "L", chance: 0.24, low: 0.18, high: 0.32, bid: 0.08, ask: 0.1, askSize: 5000 }));
  assert.equal(long.part, "long-shot");
  assert.ok(long.practice.cost <= 1);
  const third = made(madeUp({ id: "T", chance: 0.5, low: 0.42, high: 0.58, bid: 0.24, ask: 0.25 }));
  assert.deepEqual(bigPayouts([long, made(madeUp()), third]).map((c) => c.id), ["T", "L"]);
});

test("what became of a card: PASS above the limit, DONE without a result until its day", () => {
  const c = made(madeUp()), day = JUDGE.on;
  assert.equal(laterState(c, T0, madeUp(), day, false, null).state, "PRACTICE ONLY");
  const dear = laterState(c, T0, madeUp({ ask: 0.56, bid: 0.54 }), day, false, null);
  assert.deepEqual([dear.state, dear.stateWhy], ["PASS", "The price is now too high."]);
  assert.equal(laterState(c, T0 + 51 * 60_000, null, day, false, null).state, "PASS", "nine minutes to the start");
  const over = T0 + 300 * 60_000;
  assert.deepEqual([laterState(c, over, null, day, false, true).state, laterState(c, over, null, day, false, true).stateWhy], ["DONE", "Over. On July 1, 2027 we will show how these cards did."], "a stored result is not told before its day");
  assert.equal(laterState(c, over, null, day, true, true).stateWhy, "The pick was right.");
  assert.equal(laterState(c, over, null, day, true, null).stateWhy, "Over. No result is stored yet.");
  const live = made(madeUpLive());
  assert.equal(laterState(live, T0 + 7 * 60_000, null, day, false, null).stateWhy, "The score may have changed since.");
});

test("two programs agree on the limit and the amount in 4,000 made-up cases", () => {
  let s = 7;
  const r = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  let withAmount = 0;
  for (let i = 0; i < 4000; i++) {
    const venue = r() < 0.5 ? "kalshi" : "polymarket", feeRate = r() < 0.5 ? null : Math.round(r() * 100) / 1000, near = Math.round(r() * 980 + 10) / 1000, price = Math.max(0.02, Math.round((near - r() * 0.2) * 100) / 100), resting = Math.floor(r() * 400), budget = [0, 100, 250, 1000][Math.floor(r() * 4)];
    assert.equal(limitOf(near, venue, feeRate), limitB(near, venue, feeRate), `limit ${JSON.stringify({ venue, feeRate, near })}`);
    const left = { event: budget * 0.05 * r(), day: budget * 0.15 * r() }, c = { venue, price, feeRate, near, resting };
    const a = amountOf(c, budget, left), b = amountB(c, budget, left.event, left.day);
    assert.deepEqual([a.shares, a.cost], [b.shares, b.cost], JSON.stringify({ c, budget, left }));
    if (a.shares) withAmount++;
  }
  assert.ok(withAmount > 500, `${withAmount}`);
});

test("the code's figures are the entry's, and each closed kind names an entry that exists", () => {
  const entries = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries as { id: string; rule?: Record<string, string>; passRule?: string; judgeOn?: string }[];
  const rule = entries.find((e) => e.id === CARD_RULE_ID)!, cards = entries.find((e) => e.id === CARDS_ID)!;
  assert.match(rule.rule!.chance, /before the start 8 points either way, winner during the game 5, total during the game 6/);
  assert.deepEqual(OPEN.map((k) => k.half), [0.08, 0.05, 0.06]);
  assert.match(rule.rule!.amount, /5% of the budget a bet \(1% for a long shot\), 5% an event, 15% a day/);
  assert.match(rule.rule!.card, /from 2 to 95 cents; the price at most 45 minutes old before a game \(the page's own limit\) and 20 during one, no more than 15 from the score; the score at most 10 minutes old/);
  assert.match(cards.passRule!, /at least 100 games on at least 20 days, a mean above zero with t at least 2\.5/);
  assert.ok(cards.judgeOn!.startsWith(JUDGE.on));
  const ids = new Set(entries.map((e) => e.id));
  for (const k of Object.values(CLOSED)) for (const id of k.entries) assert.ok(ids.has(id), id);
});
