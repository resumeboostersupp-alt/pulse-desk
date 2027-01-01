// card11: the one look at the open cards (order, end, words, a tap's target), and the sentence beside a BUY of the boards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { cardOf, type Card, type CardIn } from "../kpm157/card.ts";
import { cardRow } from "../kpm157/shown.ts";
import { gamesWithBuy } from "../kpm157/questions.ts";
import { madeUp, madeUpLive, T0 } from "../kpm157/made-up.ts";
import { closedCard, hardWords } from "../kpm157/words.ts";
import { ABOUT, buyWords, endsIn, eventsOf, lookLine, lookTitle, markBuys, oneOpen, soonestFirst } from "./look.ts";

tsxImports();
const { BetCardsPart } = await import("../../components/bet-cards.tsx");
const made = (x: CardIn): Card => { const r = cardOf(x, T0); assert.ok("card" in r, JSON.stringify(r)); return r.card; };
const late = made(madeUp({ id: "A", eventKey: "a" })), soon = made(madeUpLive({ id: "B", eventKey: "b", event: "Seals at Crows" })), big = made(madeUp({ id: "C", eventKey: "c", event: "Goats at Lynx", chance: 0.24, low: 0.18, high: 0.32, bid: 0.08, ask: 0.1, askSize: 5000, endsAt: new Date(T0 + 600 * 60_000).toISOString() }));
const bet: Card = { ...big, key: "bet", state: "BET" };
const view = (cards: Card[], past: Card[] = []) => ({ at: new Date(T0).toISOString(), cards, past, why: "We checked 4 hockey bets.", when: "We look again every half hour.", soFar: { cards: 3, games: 2, over: 1 } });
const draw = (cards: Card[], past: Card[] = [], venue?: string) => renderToStaticMarkup(h(BetCardsPart as unknown as ComponentType<Record<string, unknown>>, { now: T0, view: view(cards, past), venue }));

test("BET first, then the soonest to end; what a card pays changes nothing, and PASS and DONE are no part of it", () => {
  const list = [big, late, { ...late, key: "off", state: "PASS" as const }, soon, bet, { ...soon, key: "none", endsAt: null }];
  assert.deepEqual(soonestFirst(list).map((c) => c.key), [bet.key, soon.key, late.key, big.key, "none"]);
  assert.equal(list[0], big, "the list given stays as it was");
  assert.deepEqual([lookTitle([late, soon]), lookTitle([bet, late]), oneOpen(late, T0)], ["2 open now, the soonest to end first", "2 open now: BET first, then the soonest to end", "1 open now. It ends in about 4 hours."]);
});

test("when it ends, in words", () => {
  const at = (min: number | null, coin = false) => endsIn({ endsAt: min == null ? null : new Date(T0 + min * 60_000).toISOString(), ...(coin ? { coin: {} as Card["coin"] } : {}) }, T0);
  assert.deepEqual([at(null), at(-5), at(9), at(42), at(42, true), at(89), at(90), at(100), at(1320, true), at(60 * 72)],
    ["ends when the game is over", "ends in the next few minutes", "ends in the next few minutes", "ends in about 40 minutes", "ends in 40 minutes", "ends in about 90 minutes", "ends in about 2 hours", "ends in about 2 hours", "ends in about 22 hours", "ends in about 3 days"]);
});

test("a line says the pick, the most to pay and the end; every line is in easy words", () => {
  assert.deepEqual(lookLine(late, T0), { state: "PRACTICE ONLY", pick: "Pick YES: Will the Bears win by 2 goals or more?", pay: "Pay up to 54¢.", ends: "ends in about 4 hours" });
  assert.equal(lookLine({ ...late, what: "Will Ether be above $1,650 at 12 noon New York time on Friday, January 11?" }, T0).pick, "Pick YES: Will Ether be above $1,650 at 12 noon?");
  assert.equal(lookLine({ ...late, what: "Will Ether be above $1,650 at midnight New York time, as Friday, January 11, starts?" }, T0).pick, "Pick YES: Will Ether be above $1,650 at midnight?");
  for (const line of [ABOUT, lookTitle([late, soon]), lookTitle([bet, late]), oneOpen(late, T0), lookLine(late, T0).pick, lookLine(late, T0).pay, buyWords([{ ...late, boardBuy: true }, { ...soon, boardBuy: true }])!]) assert.deepEqual(hardWords(line, ["Bears", "Foxes", "Seals", "Crows"]), [], line);
});

test("a BUY on the same event is named once, only while its card is open; the card's own words and its row in the record do not say it", () => {
  const list = [{ venue: "kalshi", id: "X", eventKey: "a" }, { venue: "kalshi", id: "Y", eventKey: "b" }], events = eventsOf(list, new Set(["kalshi|X", "polymarket|Y"]));
  assert.deepEqual([...events], ["a"]);
  const [a, b] = markBuys([late, { ...soon, boardBuy: true }], events);
  assert.deepEqual([a.boardBuy, "boardBuy" in b], [true, false], "an old mark does not stay");
  assert.equal(buyWords([a, b]), "The boards also have a BUY on Foxes at Bears: it only says that our chance is higher than the price, and that is not proven.");
  assert.deepEqual([buyWords([late]), buyWords([{ ...a, state: "PASS" }])], [null, null]);
  assert.deepEqual(cardRow(a, closedCard(a)), cardRow(late, closedCard(late)));
  assert.doesNotMatch(JSON.stringify(closedCard(a)), /BUY/);
});

test("a hockey game is found from any BUY on it, and from no other bet", () => {
  const kept = { at: "", games: [{ g: { league: "NHL", day: "2027-01-12", home: "FLA", away: "BOS", startsAt: null } }], lines: {} } as never, row = (id: string) => ({ venue: "kalshi", id, event: "", url: "" }) as never;
  const rows = [row("KXNHLGOAL-27JAN12BOSFLA-X1"), row("KXNHLGAME-27JAN13BOSFLA-FLA"), row("KXNHLGAME-27JAN12NYRNJD-NYR")];
  assert.deepEqual([...gamesWithBuy(rows, new Set(["kalshi|KXNHLGOAL-27JAN12BOSFLA-X1", "kalshi|KXNHLGAME-27JAN13BOSFLA-FLA", "kalshi|KXNHLGAME-27JAN12NYRNJD-NYR"]), kept)], ["NHL|2027-01-12|BOS|FLA"]);
  assert.deepEqual([gamesWithBuy(rows, new Set(), kept).size, gamesWithBuy(rows, new Set(["kalshi|KXNHLGOAL-27JAN12BOSFLA-X1"]), null).size], [0, 0]);
});

test("drawn: a line a card in the same order as the cards, each tap lands on a card that is there; one card needs no list", () => {
  const page = draw([big, late, soon]), targets = [...page.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]), ids = [...page.matchAll(/<li id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(targets.length, 3);
  assert.deepEqual(targets, ids);
  assert.ok(targets[0].includes("-B-"), "the soonest first");
  const one = draw([late]);
  assert.ok(wordsOf(one).includes("1 open now. It ends in about 4 hours."));
  assert.doesNotMatch(one, /href="#/);
});

test("drawn: with no card the empty day's words only, also where the cards stand on the other exchange", () => {
  for (const page of [draw([]), draw([late], [], "polymarket")]) {
    assert.doesNotMatch(page, /data-one-look|<table|aria-label="Which cards"/);
    assert.ok(wordsOf(page).includes("Nothing to bet on right now") && !wordsOf(page).includes(ABOUT));
  }
});
