// card18: the words say what the stored seasons say, are easy, and are drawn only while the switch is on; no amount changes with it; and
// the stored seasons are the ones the two programs agree on.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { amountB } from "../kpm157/card-b.ts";
import { amountOf, cardOf, type Card } from "../kpm157/card.ts";
import { madeUp, T0 } from "../kpm157/made-up.ts";
import { hardWords, moreOf, usualLosingRun } from "../kpm157/words.ts";
import { practiceSeasons } from "./season-results.ts";
import { madeUpRun, RUN_LABEL, runCaption, SEASONS_ID, togetherWords, winterWords } from "./winter.ts";

tsxImports();
const { BetCardsPart, CardMore } = await import("../../components/bet-cards.tsx");
const { winterOn, winterStatus } = await import("./winter.server.ts");
const read = (p: string) => JSON.parse(readFileSync(new URL(`../../../research/${p}`, import.meta.url), "utf8"));
const KINDS = ["nhl-spread-before", "coin-day", "wx-high", "nba-winner", "line-winner"];
const made = cardOf(madeUp(), T0);
assert.ok("card" in made);
const one: Card = made.card, coin: Card = { ...one, key: "kalshi|MADE-UP-2|yes|coin-day", id: "MADE-UP-2", eventKey: "COIN|made-up", kind: "coin-day", part: "coin-day" };
const draw = (cards: Card[], winter?: boolean) => renderToStaticMarkup(h(BetCardsPart as unknown as ComponentType<Record<string, unknown>>, { now: T0, view: { ...(winter ? { winter } : {}), at: new Date(T0).toISOString(), cards, past: [], why: "", when: "", soFar: { cards: 1, games: 1, over: 0 } } }));

test("the stored seasons: the entry's own id, the bars of both programs, and the shares the page says", () => {
  const all = read("card18/seasons.json");
  assert.equal(all.registerId, SEASONS_ID);
  assert.ok((read("register.json").entries as Array<{ id: string }>).some((e) => e.id === SEASONS_ID));
  const POTS = ["hockey", "coins", "weather", "nba", "lines", "all"] as const, WORLDS = ["right", "half", "quarter", "nothing", "worse"] as const;
  for (const pot of POTS) for (const w of WORLDS) {
    const seen = [all.js, all.py].flatMap((p) => ["apart", "together"].map((how) => p.now[pot][`${w}|${how}`][2] as number));
    assert.equal(practiceSeasons.halfLost[pot][w], Math.ceil(Math.max(...seen) - 1e-9) + 0, `${pot} ${w}`);
  }
  assert.equal(practiceSeasons.limitsTried, 15);
  assert.equal(practiceSeasons.limitsThatPassed, 0);
  assert.deepEqual(Object.keys(all.js).filter((r) => !all.missed[r] || !Object.keys(all.missed[r]).length), [], "no rule met every bar");
});

test("the second program's 3,000 amounts: the site's sum and card-b.ts give the same", () => {
  const deck = read("card18/deck.json") as Array<[number, number, number, number, number, number]>;
  assert.equal(deck.length, 3000);
  for (const [price, near, event, day, shares, cost] of deck) {
    const c = { venue: "kalshi", price, feeRate: null, near, resting: 1e6 }, a = amountOf(c, 100, { event, day }), b = amountB(c, 100, event, day);
    assert.deepEqual([a.shares, a.cost, b.shares, b.cost], [shares, cost, shares, cost]);
  }
});

test("easy words: both ends of what may be true, no promise, no advice, no amount to win", () => {
  for (const t of [...KINDS.map(winterWords), togetherWords([one, coin])!, runCaption(madeUpRun(0.4)!)]) {
    assert.deepEqual(hardWords(t), [], t);
    assert.doesNotMatch(t, /will win|you should|sure|safe/i);
  }
  for (const k of KINDS) assert.match(winterWords(k), /if our number is right\. .*if our number is no better than the price\. We do not know yet which is true\.$/);
  assert.equal(togetherWords([one, { ...one, id: "x" }]), null, "one kind has one made-up $100");
  assert.equal(togetherWords([]), null);
});

test("the made-up run: the usual longest losing run of the card's own words, about as many wins as the chance says, the same each time", () => {
  for (let p = 3; p <= 97; p++) {
    const r = madeUpRun(p / 100);
    assert.ok(r, `${p}`);
    assert.equal(r.won.length, 50);
    assert.equal(r.longest, usualLosingRun(p / 100));
    assert.ok(Math.abs(r.won.filter(Boolean).length - Math.round((p / 100) * 50)) <= 1);
  }
  assert.deepEqual(madeUpRun(0.42), madeUpRun(0.42));
});

test("off: nothing new is drawn. On: the closed cards read the same, word for word, and no amount moves", async () => {
  const off = draw([one, coin]), on = draw([one, coin], true);
  assert.doesNotMatch(off, /data-winter|data-run-picture|data-together/);
  assert.match(on, /data-together/);
  assert.doesNotMatch(draw([one], true), /data-together/);
  const cardsOf = (page: string) => page.slice(page.indexOf("data-bet-card="), page.lastIndexOf("</dl>"));
  assert.equal(wordsOf(cardsOf(on)), wordsOf(cardsOf(off)));
  const drawer = (winter?: boolean) => renderToStaticMarkup(h(CardMore as unknown as ComponentType<Record<string, unknown>>, { card: one, view: { ...(winter ? { winter } : {}), soFar: null }, mine: null, now: T0 }));
  assert.doesNotMatch(drawer(), /data-winter|data-run-picture/);
  assert.match(drawer(true), /data-winter/);
  assert.equal(drawer(true).match(/<span class="aspect-square[^"]*"/g)?.length, 50);
  assert.ok(wordsOf(drawer(true)).includes(winterWords(one.kind)));
  assert.ok(moreOf(one, T0, null).some((m) => m.label === RUN_LABEL), "the picture stands under the card's own words on losing runs");
  const sql = (value: unknown) => ({ query: async () => (value === undefined ? [] : [{ value }]) }) as unknown as Parameters<typeof winterOn>[0];
  assert.equal(await winterOn(sql(undefined)), false);
  assert.equal(await winterOn(sql({ on: true, since: "2026-12-31T00:00:00Z" })), true);
  const s = await winterStatus(sql(undefined));
  assert.deepEqual([s.on, s.limitsThatPassed, Object.keys(s.says).length], [false, 0, 6]);
});
