// card1: coin cards on made-up questions: the range, the line to check first, the ages, one card a coin and minute, the words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chooseCards, feeOf, laterState, type Card } from "../kpm157/card.ts";
import { COIN_KIND, RULE } from "../kpm157/kinds.ts";
import { closedCard, hardWords, moreOf } from "../kpm157/words.ts";
import { COIN, COIN_FULL, coinIn, coinMaker, coinQuestion, forDay, linesOf, pastLine, rangeAt, type CoinAsk } from "./coins.ts";
import { bothWhy } from "./words.ts";
import { clockWords, COIN_CARDS_ID, COIN_JUDGE, COIN_RULE_ID } from "./ids.ts";
import { C0, hoursOn, madeCoin, madePast, madeRead } from "./made-up.ts";

const MIN = 60_000;
const run = (q: CoinAsk, now = C0) => coinMaker([q])(coinIn(q)!, now);
const made = (q: CoinAsk, now = C0): Card => { const r = run(q, now); assert.ok("card" in r, JSON.stringify(r)); return r.card; };
const why = (q: CoinAsk, now = C0) => { const r = run(q, now); return "why" in r ? r.why : null; };

test("the range is never narrower than 8 points either way, so the known lean of 4.4 lies inside it on both sides", () => {
  for (const lo of [47_000, 49_000, 50_000, 51_000, 53_000]) {
    const r = rangeAt(madeRead({ lo }), madePast(50_600))!;
    assert.ok(r.low <= Math.max(0, r.p - 0.08) + 1e-9 && r.high >= Math.min(1, r.p + 0.08) - 1e-9, `${lo} ${JSON.stringify(r)}`);
  }
});

test("a card: the most to pay is the price we saw, and the line is the last coin price at which it still holds", () => {
  const q = madeCoin(), c = made(q);
  assert.deepEqual([c.state, c.side, c.price, c.limit, c.part, c.coin!.to], ["PRACTICE ONLY", "yes", 0.5, 0.5, "coin-day", null]);
  const from = c.coin!.from!, near = (price: number) => rangeAt(q.read, q.past, Math.log(price / 50_600))!.low, need = c.limit + feeOf("kalshi", c.limit, null) + RULE.room;
  assert.ok(from % 10 === 0 && from < 50_600);
  assert.ok(near(from) >= need - 1e-9 && near(from - 20) < need, "holds at the line, not twenty dollars below it");
  assert.equal(made(madeCoin({ ask: 0.495 })).limit, 0.5, "rounded up to a whole cent");
  const no = made(madeCoin({ read: madeRead({ lo: 51_000 }), bid: 0.55, ask: 0.57 }));
  assert.deepEqual([no.side, no.coin!.from], ["no", null]);
  assert.ok(no.coin!.to! > 50_600);
  const range = made(madeCoin({ read: madeRead({ lo: 49_000, hi: 50_999.99 }), bid: 0.3, ask: 0.31 })).coin!;
  assert.ok(range.from! < 50_600 && range.to! > 50_600);
  assert.deepEqual([pastLine(range, range.from!), pastLine(range, 50_600), pastLine(range, range.to! + 1)], [true, false, true]);
});

test("Ether is rounded to the dollar, and a card with no room to move is no card", () => {
  const q = madeCoin({ read: madeRead({ coin: "ETH", lo: 1599.99 }), past: madePast(1_625), bid: 0.48, ask: 0.5 }), c = made(q);
  assert.ok(Number.isInteger(c.coin!.from) && c.coin!.name === "Ether");
  // The dearest whole cent at which the near end still clears the rule leaves less than $10 of room for some price.
  const low = rangeAt(madeRead(), madePast(50_600))!.low;
  let tight = 0;
  for (let cents = 40; cents < 70; cents++) { const p = cents / 100; if (low - p - feeOf("kalshi", p, null) >= RULE.room - 1e-9) tight = p; }
  assert.ok(tight > 0);
  for (let last = 50_600; last > 50_300; last -= 3) if (linesOf(madeRead(), madePast(last), "yes", "kalshi", null, tight) === null) return;
  assert.fail("no price of the coin left the card without room");
});

test("every reason of its own for no card", () => {
  assert.equal(why(madeCoin({ past: madePast(50_600, C0, 16) })), "chance", "a coin price 16 minutes old");
  assert.equal(why(madeCoin({ seenAt: new Date(C0 - 16 * MIN).toISOString() })), "oldPrice");
  assert.equal(why(madeCoin({ past: madePast(50_600, C0, 13), seenAt: new Date(C0 - 2 * MIN).toISOString() })), "oldPrice", "11 minutes apart");
  assert.equal(why(madeCoin({ seenAt: null })), "oldPrice");
  assert.equal(why(madeCoin({ read: madeRead({ end: hoursOn(7.9) }) })), "hours");
  assert.equal(why(madeCoin({ read: madeRead({ end: hoursOn(24.1) }) })), "hours");
  assert.equal(why(madeCoin({ ask: 0.64, bid: 0.62 })), "tooDear");
  assert.equal(why(madeCoin({ askSize: 10 })), "thin");
});

test("one card for a coin and settling minute over both exchanges, and 5 dollars in all for one settling day", () => {
  const at = (id: string, over: Partial<CoinAsk> = {}) => madeCoin({ id, ...over });
  const asks = [at("A"), at("B", { ask: 0.47, bid: 0.45 }), at("P", { venue: "polymarket", ask: 0.48, bid: 0.46 }), at("E", { read: madeRead({ coin: "ETH", lo: 1600 }), past: madePast(1_625) }), at("N", { read: madeRead({ end: hoursOn(16) }) })];
  const list = asks.map((q) => coinIn(q)!), r = chooseCards(list, [], C0, coinMaker(asks), COIN_FULL);
  assert.equal(new Set(r.cards.map((c) => c.eventKey)).size, r.cards.length);
  const same = chooseCards(list.slice(0, 3), [], C0, coinMaker(asks), COIN_FULL), room = (id: string) => made(asks.find((q) => q.id === id)!).room;
  assert.deepEqual([same.cards.length, same.none["coin-day"].sameEvent], [1, 2]);
  assert.equal(same.cards[0].room, Math.max(room("A"), room("B"), room("P")), "the one with the most room");
  assert.ok(r.cards.reduce((a, c) => a + c.practice.cost, 0) <= 5);
  assert.ok((r.none["coin-day"].dayFull ?? 0) > 0);
  const had = [{ key: "x", eventKey: "other", eventDay: "2027-01-11", cost: 5, shares: 9, win: 4, firstAt: "", today: false }];
  assert.equal(chooseCards(list, forDay(had, "2027-01-11"), C0, coinMaker(asks), COIN_FULL).cards.length, 0, "the day is used up");
  assert.ok(chooseCards(list, forDay(had, "2027-01-10"), C0, coinMaker(asks), COIN_FULL).cards.length > 0);
});

test("a long shot is a part of its own with a smaller cap", () => {
  const c = made(madeCoin({ read: madeRead({ lo: 51_500 }), bid: 0.03, ask: 0.04, askSize: 9000 }));
  assert.equal(c.part, "coin-long-shot");
  assert.ok(c.practice.cost <= 1);
});

test("a card ends 40 minutes after its coin price, when it is too late, and when the bet is over", () => {
  const q = madeCoin(), c = made(q), day = COIN_JUDGE.on;
  assert.equal(Date.parse(c.goodUntil), C0 + 37 * MIN);
  assert.equal(laterState(c, C0 + 36 * MIN, null, day, false, null).state, "PRACTICE ONLY");
  assert.equal(laterState(c, C0 + 37 * MIN, null, day, false, null).state, "PASS");
  const late = hoursOn(13.5), again = madeCoin({ past: madePast(50_600, late), seenAt: new Date(late - MIN).toISOString() }, late);
  assert.equal(laterState(c, late, coinIn(again), day, false, null, coinMaker([again])).stateWhy, "Too late: under 8 hours are left, and coins move too fast.");
  const over = laterState(c, hoursOn(22), null, day, false, true);
  assert.deepEqual([over.state, over.stateWhy], ["DONE", "Over. We will show how these cards did on January 8, 2028."]);
});

test("the question in plain words, and the clock", () => {
  assert.equal(coinQuestion(madeRead()), "Will Bitcoin be $50,000 or more at 5 p.m. New York time on Monday, January 11?");
  assert.equal(coinQuestion(madeRead({ coin: "ETH", lo: 1600, source: "binance", end: Date.parse("2027-01-11T17:00:00Z") })), "Will Ether be above $1,600 at 12 noon New York time on Monday, January 11?");
  assert.equal(coinQuestion(madeRead({ lo: 45_000, hi: 49_999.99 })), "Will Bitcoin be between $45,000 and $50,000 at 5 p.m. New York time on Monday, January 11?");
  assert.equal(coinQuestion(madeRead({ lo: null, hi: 46_000 })), "Will Bitcoin be below $46,000 at 5 p.m. New York time on Monday, January 11?");
  assert.deepEqual(["2027-01-11T04:59:00Z", "2027-01-11T05:00:00Z"].map((x) => clockWords(Date.parse(x))), ["11:59 p.m.", "midnight"]);
});

test("every line of a coin card in every state keeps to the rule for easy words, and says what a game's card may not", () => {
  const cards = [made(madeCoin()), made(madeCoin({ venue: "polymarket", read: madeRead({ lo: 51_000, source: "binance", end: Date.parse("2027-01-11T17:00:00Z") }), bid: 0.55, ask: 0.57 })), made(madeCoin({ read: madeRead({ lo: 49_000, hi: 50_999.99 }), bid: 0.3, ask: 0.31 })), made(madeCoin({ read: madeRead({ lo: 51_500 }), bid: 0.03, ask: 0.04, askSize: 9000 }))];
  for (const c of cards) for (const state of ["PRACTICE ONLY", "BET", "PASS", "DONE"] as const) {
    const k = closedCard({ ...c, state }, { shares: 3, cost: 1.5, win: 1.5 }), more = moreOf({ ...c, state }, C0, { cards: 3, games: 2, over: 1 });
    for (const line of [k.note ?? "", k.what, k.pay, k.amount, k.why, ...more.map((m) => `${m.label}. ${m.text}`)]) {
      assert.deepEqual(hardWords(line, ["New York", "January", "CF Benchmarks", "Binance"]), [], line);
      assert.doesNotMatch(line, /\bgame|\bteam|\bplayer|\bscore|goal/i, line);
    }
  }
  const [k, p] = cards.map((c) => closedCard(c)), said = (c: Card) => moreOf(c, C0, null).map((m) => m.text).join(" ");
  assert.match(k.note!, /^Check first: Bitcoin must be above \$[\d,]+ now\. If it is not, leave this one\.$/);
  assert.match(k.amount, /^\$0 of real money: not proven yet\./);
  assert.match(p.note!, /must be below/);
  assert.match(said(cards[0]), /average of the last minute before 5 p\.m\. New York time/);
  assert.match(said(cards[1]), /last Bitcoin price on Binance in the minute that closes at 12 noon New York time/);
  assert.match(said(cards[0]), /up to 4 in 100 too high/);
});

test("the code's figures are the entry's", () => {
  const entries = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries as Array<{ id: string; rule?: Record<string, string>; passRule?: string; judgeOn?: string }>;
  const rule = entries.find((e) => e.id === COIN_RULE_ID)!.rule!, record = entries.find((e) => e.id === COIN_CARDS_ID)!;
  assert.match(rule.which, /with 8 to 24 hours left/);
  assert.match(rule.range, /8 points either way/);
  assert.match(rule.prices, /at most 15 minutes old and at most 10 minutes apart/);
  assert.match(rule.checkFirst, /leaves 2 cents after the fee, rounded toward the price we saw to \$10 for Bitcoin and \$1 for Ether/);
  assert.match(rule.ends, /^40 minutes after its coin price/);
  assert.match(rule.amount, /5% in all for the coin cards that settle on one New York day/);
  assert.deepEqual([COIN.fromHours, COIN.toHours, COIN_KIND.half, COIN.freshMin, COIN.apartMin, COIN.lastsMin, COIN.perDay, COIN.rowsPerDay, COIN.round.BTC, COIN.round.ETH, RULE.room], [8, 24, 0.08, 15, 10, 40, 0.05, 20, 10, 1, 0.02]);
  assert.match(record.passRule!, /at least 100 cases on at least 60 days, a mean above zero with t at least 2\.5/);
  assert.deepEqual([COIN_JUDGE.units, COIN_JUDGE.days, COIN_JUDGE.t, record.judgeOn!.slice(0, 10), record.judgeOn!.includes(COIN_JUDGE.eventBy)], [100, 60, 2.5, COIN_JUDGE.on, true]);
});

test("an empty list gives one reason where both parts have the same one", () => {
  const dear = "For most of them: the price is too high.";
  assert.equal(bothWhy(`We checked 1 hockey bet. ${dear}`, `We checked 44 Bitcoin and Ether bets. ${dear}`), `We checked 1 hockey bet and 44 Bitcoin and Ether bets. ${dear}`);
  assert.equal(bothWhy("No game today.", `We checked 44 Bitcoin and Ether bets. ${dear}`), `No game today. We checked 44 Bitcoin and Ether bets. ${dear}`);
  assert.equal(bothWhy("No game today.", null), "No game today.");
});

test("a card that no move within 5% ends still names two prices to check", () => {
  const l = linesOf(madeRead({ lo: 49_999.99, hi: 50_999.99 }), madePast(50_600), "no", "kalshi", null, 0.2)!;
  assert.ok(l.from! > 50_600 * 0.95 && l.from! < 50_600 * 0.952 && l.to! < 50_600 * 1.052 && l.to! > 50_600 * 1.05, JSON.stringify(l));
});
