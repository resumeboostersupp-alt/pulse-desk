// card2: the day's plan, its budget, the line of one game and the cards from it, on made-up figures. Pure; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseCards, WHY, type CardIn } from "../kpm157/card.ts";
import type { OddsEvent } from "../outside/the-odds-api.ts";
import { gameOfCard, gapsOf, lineIn, lineMaker, roomAt, type Bet } from "./cards.ts";
import { LINE, READ, type League } from "./ids.ts";
import { lineOnTime } from "./lines.ts";
import { dayOf, dueNow, pricesFor, roomOf, type Open } from "./plan.ts";

const MIN = 60_000, HOUR = 60 * MIN, iso = (t: number) => new Date(t).toISOString();
/** 12 January 2027, 18:10 in New York. */
const NOW = Date.parse("2027-01-12T23:10:00Z"), USED = { day: 2, month: 100 };
let id = 0;
const open = (league: League, inMin: number, over: Partial<Open> = {}, game = `G${id}`): Open => ({ q: { venue: "kalshi", id: `K${String(++id).padStart(3, "0")}`, event: "", outcome: "", closes: null, rule: null }, key: `kalshi|K${id}`, league, start: NOW + inMin * MIN, game, bid: 0.5, ask: 0.52, seenAt: iso(NOW - 5 * MIN), ...over });
const many = (n: number, f: () => Open) => Array.from({ length: n }, f);

test("the league with the most open bets today first; three at most; the hour that holds the most of them", () => {
  const list = [...many(3, () => open("NHL", 50)), ...many(2, () => open("NBA", 50)), ...many(6, () => open("NCAAMB", 200)), ...many(2, () => open("NCAAMB", 30)), open("NFL", 40), open("NCAAF", 26 * 60)];
  assert.deepEqual(dayOf(list, NOW).map((d) => [d.league, d.bets, d.inGroup]), [["NCAAMB", 8, 6], ["NHL", 3, 3], ["NBA", 2, 2], ["NFL", 1, 1]], "a game of tomorrow is not today's");
  const r = dueNow(list, new Set(), USED, NOW);
  assert.deepEqual([r.read, r.why], [["NHL", "NBA"], { NCAAMB: "its games are not close enough yet" }], "the fourth league is not read");
  assert.deepEqual(dueNow(list, new Set(["NHL"]), USED, NOW).read, ["NBA"], "each once a day");
  assert.deepEqual(dueNow([], new Set(), USED, NOW), { read: [], why: {}, days: [] }, "no games, no request");
});

test("read from 65 to 15 minutes before the group's first game, and only beside a price of the last quarter of an hour", () => {
  const due = (min: number, over: Partial<Open> = {}) => { const r = dueNow([open("NBA", min, over)], new Set(), USED, NOW); return r.read[0] ?? r.why.NBA; };
  assert.deepEqual([due(66), due(65), due(15), due(14)], ["its games are not close enough yet", "NBA", "NBA", "its games were too close or had begun"]);
  // Looking twice an hour, every group is met at least once.
  for (let m = 200; m < 230; m++) assert.ok([0, 30, 60, 90, 120, 150, 180].some((x) => m - x <= READ.toMin && m - x >= READ.fromMin), String(m));
  for (const over of [{ seenAt: iso(NOW - 16 * MIN) }, { seenAt: null }, { bid: null }, { ask: 1 }] as Array<Partial<Open>>) assert.equal(due(40, over), "no fresh price to set beside it");
});

test("the budget: the older readers come first, and these reads stop first", () => {
  assert.equal(roomOf(USED, 0, NOW).reads, 3);
  assert.equal(roomOf(USED, 2, NOW).reads, 1);
  assert.deepEqual([roomOf({ day: 11, month: 100 }, 0, NOW).reads, roomOf({ day: 12, month: 100 }, 0, NOW).reads], [1, 0]);
  // 19 days are still to come on 12 January: 390 - 190 = 200.
  assert.deepEqual([roomOf({ day: 0, month: 199 }, 0, NOW).reads, roomOf({ day: 0, month: 200 }, 0, NOW).reads], [1, 0]);
  assert.equal(roomOf({ day: 0, month: 389 }, 0, Date.parse("2027-01-31T20:00:00Z")).reads, 1);
  const r = dueNow([open("NHL", 40), open("NHL", 40), open("NBA", 40)], new Set(), { day: 11, month: 100 }, NOW);
  assert.deepEqual([r.read, r.why.NBA], [["NHL"], "the allowance ends here"]);
});

test("the exchange is asked for one side of each game about to be read, and for no other", () => {
  const a = open("NBA", 45, {}, "A"), b = open("NBA", 45, {}, "A"), c = open("NBA", 80, {}, "C"), pm = { ...open("NBA", 45, {}, "D") };
  pm.q = { ...pm.q, venue: "polymarket" };
  assert.deepEqual(pricesFor([b, a, c, pm], new Set(), NOW), [a.q.id, c.q.id]);
  assert.deepEqual(pricesFor([a, c], new Set(["NBA"]), NOW), []);
  assert.deepEqual(pricesFor([open("NBA", 200)], new Set(), NOW), []);
  assert.equal(pricesFor(many(90, () => open("NBA", 45)), new Set(), NOW).length, READ.mostIds);
});

const START = iso(NOW + 45 * MIN);
const book = (home: number, away: number, ageMin = 1) => ({ key: "b", title: "B", lastUpdate: iso(NOW - ageMin * MIN), prices: { "Boston Celtics": home, "Chicago Bulls": away } });
const ev = (books: OddsEvent["books"], over: Partial<OddsEvent> = {}): OddsEvent => ({ id: "e1", sport: "basketball_nba", commence: START, home: "Boston Celtics", away: "Chicago Bulls", books, ...over }) as OddsEvent;

test("a line: the margin out by plain scaling, a plain average, 8 points either way or the books' own spread", () => {
  const l = lineOnTime(ev([book(1.6, 2.4), book(1.6, 2.4, 3), book(1.6, 2.4)]), NOW)!;
  assert.deepEqual([l.p.map((x) => x && +x.toFixed(4)), l.low.map((x) => x && +x.toFixed(4)), l.high.map((x) => x && +x.toFixed(4)), l.books, l.said, l.game], [[0.6, null, 0.4], [0.52, null, 0.32], [0.68, null, 0.48], 3, iso(NOW - 3 * MIN), "card2|e1"]);
  const wide = lineOnTime(ev([book(1.6, 2.4), book(1.6, 2.4), book(2.5, 1.6)]), NOW)!;
  assert.ok(Math.abs(wide.low[0]! - 0.4 / (0.4 + 0.625)) < 1e-9, "the lowest book is the lower end");
  assert.equal(lineOnTime(ev([book(1.6, 2.4), book(1.6, 2.4), book(1.6, 2.4, 6)]), NOW), null, "two fresh books are too few");
  assert.equal(lineOnTime(ev([book(1.6, 2.4), book(1.6, 2.4), book(1.6, 2.4)], { commence: iso(NOW - MIN) }), NOW), null);
  assert.equal(lineOnTime(ev([book(1.6, 2.4), book(1.6, 2.4), book(1.6, 2.4)], { sport: "cricket" }), NOW), null);
});

const LINE1 = lineOnTime(ev([book(1.4, 3.2), book(1.4, 3.2), book(1.4, 3.2)]), NOW)!; // 69.6 for Boston
const bet = (over: Partial<Bet> = {}): Bet => ({ q: { venue: "kalshi", id: "KXNBAGAME-27JAN12CHIBOS-BOS", event: "Chicago vs Boston (CHI vs BOS (Jan 12))", outcome: "Boston", closes: null, rule: null }, key: "kalshi|KXNBAGAME-27JAN12CHIBOS-BOS", league: "NBA", start: Date.parse(START), game: "g", bid: 0.53, ask: 0.54, bidSize: 5000, askSize: 5000, feeRate: null, seenAt: iso(NOW - 4 * MIN), ...over });
const none = new Set<string>(), GAME = "GAME|NBA|2027-01-12|BOS|CHI";

test("a card: the bookmakers' chance, the near end sets the limit, never BET, and it ends 40 minutes after its line", () => {
  const x = lineIn(bet(), { line: LINE1, side: "home" })!, r = lineMaker(none, none)(x, NOW);
  assert.ok("card" in r, JSON.stringify(r));
  const c = r.card;
  assert.deepEqual([c.state, c.kind, c.part, c.side, c.what, c.pick, c.event, c.eventKey], ["PRACTICE ONLY", "line-winner", "line-winner", "yes", "Will the Boston Celtics beat the Chicago Bulls?", "YES", "Chicago Bulls at Boston Celtics", GAME]);
  assert.ok(Math.abs(c.near - (c.chance - 0.08)) < 1e-3 && c.limit < c.near);
  assert.equal(c.goodUntil, iso(NOW + 35 * MIN), "ten minutes before the start is sooner than 40 after the line");
  const early = lineOnTime(ev([book(1.4, 3.2), book(1.4, 3.2), book(1.4, 3.2)], { commence: iso(NOW + 3 * HOUR) }), NOW)!, e = lineMaker(none, none)(lineIn(bet(), { line: early, side: "home" })!, NOW);
  assert.ok("card" in e && e.card.goodUntil === iso(NOW - MIN + LINE.lastsMin * MIN));
  // The other side of the same bet, and Polymarket's own words for a side.
  const no = lineMaker(none, none)(lineIn(bet({ q: { ...bet().q, outcome: "Chicago", id: "KXNBAGAME-27JAN12CHIBOS-CHI" }, bid: 0.46, ask: 0.47 }), { line: LINE1, side: "away" })!, NOW);
  assert.ok("card" in no && no.card.side === "no" && no.card.what === "Will the Chicago Bulls beat the Boston Celtics?" && no.card.pick === "NO");
  const pm = lineMaker(none, none)(lineIn(bet({ q: { venue: "polymarket", id: "9", event: "Bulls vs. Celtics", outcome: "Bulls", closes: null, rule: null }, bid: 0.46, ask: 0.47 }), { line: LINE1, side: "away" })!, NOW);
  assert.ok("card" in pm && pm.card.pick === '"Celtics"' && pm.card.what === "Will the Boston Celtics beat the Chicago Bulls?");
});

test("no card, each with its reason; a board BUY and a game that has a card of ours come first", () => {
  const f = { line: LINE1, side: "home" as const }, at = (over: Partial<Bet>, buys = none, taken = none, now = NOW) => { const r = lineMaker(buys, taken)(lineIn(bet(over), f)!, now); return "why" in r ? r.why : "card"; };
  assert.equal(at({}, new Set(["kalshi|KXNBAGAME-27JAN12CHIBOS-BOS"])), "boardBuy");
  assert.equal(at({}, none, new Set([GAME])), "sameEvent");
  assert.equal(at({ seenAt: iso(NOW - 16 * MIN) }), "oldPrice");
  assert.equal(at({ seenAt: iso(NOW - 14 * MIN) }), "oldPrice", "13 minutes from the line");
  assert.equal(at({ bid: null }), "noPrice");
  assert.equal(at({ bid: 0.6, ask: 0.62 }), "tooDear");
  assert.equal(at({ askSize: 10 }), "thin");
  assert.equal(at({ seenAt: iso(NOW + 20 * MIN) }, none, none, NOW + 20 * MIN), "oldLine");
  assert.equal(at({}, none, none, NOW + 36 * MIN), "late");
  assert.match(WHY.boardBuy, /gets no card/);
});

test("one card a game over both exchanges, and the best room first", () => {
  const a = lineIn(bet(), { line: LINE1, side: "home" })!, b = lineIn(bet({ q: { venue: "polymarket", id: "9", event: "Bulls vs. Celtics", outcome: "Bulls", closes: null, rule: null }, bid: 0.49, ask: 0.5 }), { line: LINE1, side: "away" })!;
  const r = chooseCards([a, b], [], NOW, lineMaker(none, none));
  assert.deepEqual([r.cards.length, r.cards[0].venue, r.none["line-winner"]], [1, "polymarket", { sameEvent: 1 }]);
});

test("gaps: what an old price adds is counted apart", () => {
  const x = (over: Partial<CardIn>): CardIn => ({ ...lineIn(bet(), { line: LINE1, side: "home" })!, ...over });
  assert.ok(Math.abs(roomAt(x({ chance: 0.7, bid: 0.53, ask: 0.54 }), 0.08)! - (0.7 - 0.08 - 0.54 - 0.02)) < 0.004);
  assert.deepEqual(gapsOf([x({}), x({ priceAt: iso(NOW - 2 * HOUR), bid: 0.3, ask: 0.31 }), x({ bid: 0.68, ask: 0.69 }), x({ bid: null })], NOW), { withPrice: 3, under15: 2, left: [1, 1, 1], leftAnyAge: [2, 2, 2] });
});

test("the game of a hockey or basketball card of ours has the same name here", () => {
  assert.equal(gameOfCard({ kind: "nba-winner" as never, event: "Chicago Bulls at Boston Celtics", startsAt: START }), GAME);
  assert.equal(gameOfCard({ kind: "nhl-spread-before", event: "Seattle Kraken at Vancouver Canucks", startsAt: START }), "GAME|NHL|2027-01-12|SEA|VAN");
  assert.equal(gameOfCard({ kind: "coin-day", event: "Bitcoin", startsAt: null }), null);
});
