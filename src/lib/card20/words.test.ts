// card20: the easier words. Off, the page reads as it did; on, nothing is lost, every line is in easy words, and a rule is never said
// beyond what the site holds of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Sql } from "../db.ts";
import type { BestBetsPart } from "../best-bets.ts";
import { rowWaitWords } from "../best-bets-shown.ts";
import { callWaitWords, waitWords, waitWordsEasy } from "../card3/wait.ts";
import { runCaption, madeUpRun } from "../card18/winter.ts";
import { T0 as B0 } from "../kpm164/made-up.ts";
import { faceOf } from "../kpm164/words.ts";
import { shortOf } from "../kpm170/short.ts";
import type { Card } from "../kpm157/card.ts";
import { T0 } from "../kpm157/made-up.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { hardWords, moreOf } from "../kpm157/words.ts";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { easyFace, easyShort, endLine, movedWords } from "./best-words.ts";
import { GROUPS, partsOf, runEasy, togetherEasy, winterEasy } from "./card-words.ts";
import { fourCards, GAME_RULE, GAME_TERMS, sixRows } from "./made-up.ts";
import { ruleLine } from "./rules.ts";
import { endWords, hourWords } from "./when.ts";

tsxImports();
const { BetCardsPart, CardMore } = await import("../../components/bet-cards.tsx");
const { BestBets, BestBetsToday } = await import("../../components/best-bets.tsx");
const { easyOn, rulesOf, setEasy, withEasy, EASY_SWITCH_KEY } = await import("./easy.server.ts");
const four = fourCards(), all: Card[] = [four.hockey, four.nba, four.coin, four.weather];
const NAMES = ["Bears", "Foxes", "Lynx", "Kites", "Lakeside Airport", "Ida Marsh", "Corin Vale", "Asa Dorn", "National Weather Service"];
const viewOf = (o: Partial<CardsView> = {}): CardsView => ({ at: new Date(T0).toISOString(), cards: all, past: [], why: "", when: "", soFar: { cards: 3, games: 3, over: 1 }, ...o });
const draw = (c: unknown, props: Record<string, unknown>) => renderToStaticMarkup(h(c as ComponentType<Record<string, unknown>>, props));

test("when a bet ends, at every edge of a New York day and on both clock changes", () => {
  const say = (end: string, now: string, about = false) => endWords(Date.parse(end), Date.parse(now), about);
  const now = "2030-01-10T23:00:00Z"; // Thursday, 6 PM
  assert.deepEqual([
    say("2030-01-11T02:30:00Z", now), say("2030-01-11T02:30:00Z", now, true), say("2030-01-11T05:00:00Z", now), say("2030-01-11T05:30:00Z", now), say("2030-01-11T22:00:00Z", now), say("2030-01-12T05:00:00Z", now), say("2030-01-12T06:00:00Z", now), say("2030-01-17T17:00:00Z", now), say("2030-02-14T17:00:00Z", now), say("2031-01-20T17:05:00Z", now), say("2030-01-10T23:05:00Z", now),
  ], [
    "tonight at 9:30 PM ET", "tonight at about 9:30 PM ET", "tonight at midnight ET", "tomorrow (Friday) at 12:30 AM ET", "tomorrow (Friday) at 5 PM ET", "tomorrow (Friday) at midnight ET", "on Saturday at 1 AM ET", "on January 17 at noon ET", "on February 14 at noon ET", "on January 20, 2031 at 12:05 PM ET", "in the next few minutes",
  ]);
  assert.equal(say("2030-01-10T19:00:00Z", "2030-01-10T15:00:00Z"), "today at 2 PM ET");
  assert.equal(say("2030-01-11T06:00:00Z", "2030-01-11T05:10:00Z"), "today at 1 AM ET", "after midnight it is today");
  // Clocks go forward on March 10 and back on November 3, 2030.
  assert.equal(say("2030-03-10T21:00:00Z", "2030-03-09T22:00:00Z"), "tomorrow (Sunday) at 5 PM ET");
  assert.equal(say("2030-11-03T22:00:00Z", "2030-11-02T21:00:00Z"), "tomorrow (Sunday) at 5 PM ET");
  assert.equal(say("2030-11-04T05:00:00Z", "2030-11-03T20:00:00Z"), "tonight at midnight ET");
  assert.equal(hourWords(Date.parse("2030-07-10T16:00:00Z")), "noon");
});

test("Show me more: every entry of before stands once, in five parts in the order people ask", () => {
  for (const c of all) {
    const more = moreOf(c, T0, { cards: 3, games: 3, over: 1 }), parts = partsOf(c, more, {}, T0);
    assert.deepEqual(parts.map((p) => p.group), [...GROUPS]);
    const labels = parts.flatMap((p) => p.lines.map((l) => l.label));
    assert.equal(new Set(labels).size, labels.length);
    for (const m of more) assert.ok(labels.includes(m.label), m.label);
    assert.equal(labels.length, more.length + 1);
    for (const p of parts) for (const l of p.lines) assert.deepEqual(hardWords(`${l.label}. ${l.text}`, NAMES), [], l.text);
  }
  const line = (c: Card, label: string) => partsOf(c, moreOf(c, T0, { cards: 3, games: 3, over: 1 }), {}, T0).flatMap((p) => p.lines).find((l) => l.label === label)!.text;
  assert.match(line(four.hockey, "When it is decided"), /^Tonight at about 9:50 PM ET, in about 4 hours\./);
  assert.match(line(four.weather, "When it is decided"), /^The day ends on Saturday at 1 AM ET\. The report comes out later that morning/);
  assert.match(line(four.hockey, "How we have done so far"), /1 is over/);
  assert.match(line(four.hockey, "Overtime, a tie, a game moved or called off"), /could not read the rule/);
});

test("the rule line says only what is held, and says so where nothing is", () => {
  const said = ruleLine("game", "kalshi", { rule: GAME_RULE, terms: GAME_TERMS });
  assert.equal(said, "Moved to another day: the bet stays open until the game has been played, within two weeks. Called off for good: a share pays what the exchange calls a fair price. That can be less than you paid. The part of the rule we hold from Kalshi does not say what happens with overtime or a tie. Read the full rule on Kalshi first.");
  assert.deepEqual(hardWords(said), []);
  assert.match(ruleLine("game", "polymarket", undefined), /^We hold no rule from Polymarket for this bet/);
  assert.match(ruleLine("game", "kalshi", { rule: GAME_RULE, terms: null }), /does not say what happens with overtime, a tie, a game moved to another day or a game called off for good\./);
  const rule = (s: string) => ruleLine("game", "kalshi", { rule: s, terms: null });
  assert.match(rule("If the game ends in a tie, the market resolves to 50-50."), /^A tie: a share pays 50¢, on both sides\./);
  assert.match(rule("If the Bears win the game (including overtime), then the market resolves to Yes."), /^Overtime: it counts\./);
  assert.match(rule("If the Bears win the period (excluding overtime), then the market resolves to Yes."), /^Overtime: it does not count\./);
  // A sentence with one more condition is quoted, never made simpler; one sentence on two points is quoted once.
  const both = "If the game is cancelled or ends in a tie after June 1, the market will resolve 50-50.";
  assert.equal(rule(both).split(both).length, 2);
  assert.match(rule(both), /^A tie, called off for good: the rule says “/);
  assert.match(ruleLine("coin", "kalshi", { rule: "Made up.", terms: { v: 1, gap: "If no data is published, the last price is used." } }), /says “If no data is published/);
  assert.match(ruleLine("weather", "kalshi", { rule: "Made up.", terms: null }), /does not say/);
});

test("Best bets: the verdict first, the same limit and the same verdict as before", () => {
  const rows = sixRows().rows;
  assert.equal(rows.length, 6);
  for (const r of rows) {
    const a = shortOf(r, B0)!, b = easyShort(r, B0)!, f = easyFace(r, B0)!, g = faceOf(r, B0)!;
    assert.deepEqual({ ...b, limit: "" }, { ...a, limit: "" });
    assert.deepEqual(b.limit.match(/[\d.]+¢/g), a.limit.match(/[\d.]+¢/g), "the same figures");
    assert.deepEqual(f.lines.slice(0, g.lines.length).map((l) => l.label), g.lines.map((l) => l.label));
    for (const l of [b.limit, ...f.lines.map((x) => x.text)]) assert.deepEqual(hardWords(l, NAMES), [], l);
  }
  const at = (i: number) => { const r = rows[i]; assert.ok(r); return r; }, text = (i: number, label: string) => easyFace(at(i), B0)!.lines.find((l) => l.label === label)!.text;
  assert.equal(easyShort(at(0), B0)!.limit, "Low enough now. Good at 49¢ a share or less, plus fee.");
  assert.match(easyShort(at(1), B0)!.limit, /^Too much now\. Good at \d+¢ a share or less, plus fee\.$/);
  assert.match(easyShort(at(5), B0)!.limit, /^Old price: look on Kalshi first\. Good at/, "an old price is never called low enough now");
  assert.match(text(1, "Pay at most"), /^Too much now: it costs 35¢\..*can be wrong by a few points.*leave it/);
  assert.match(text(0, "Where"), /A share pays \$1 if right, \$0 if wrong\.$/);
  assert.doesNotMatch(text(2, "Where"), /if right/);
  assert.match(text(3, "Why"), /^The price of Yes went up 9¢ in one day, to 68¢\..*picks No\. That is not proven\.$/);
  assert.match(text(4, "Why"), /^The news moved toward Yes this week: 6 headlines for Yes, 1 for No\./);
  assert.equal(movedWords("Something new.", "yes"), null);
  assert.equal(endLine({ ...at(0), closesAt: null }, B0), "We do not know when it ends.");
  assert.match(endLine({ ...at(0), starts: ["polymarket"] }, B0)!, /^The event starts .*We do not know when the bet ends\.$/);
});

test("$100: the condition stands first, and all that card3's entry asks for is still there", () => {
  const w = { until: "2028-08-20T00:00:00Z" }, now = Date.parse("2026-12-31T00:00:00Z"), was = waitWords(0.009, w, now), is = waitWordsEasy(0.009, w, now, null, "both sites");
  assert.match(is, /^Only if you buy both sides at these prices, and both sites pay by the same rule: \$100 becomes about \$100\.90 after fees, paid in 2028\. That is about \d+ cents a year\. Your money is stuck/);
  assert.deepEqual(is.match(/[$\d.]*\d/g), was.match(/[$\d.]*\d/g), "the same figures");
  for (const until of [null, "2027-01-10T00:00:00Z", "2027-06-30T00:00:00Z", w.until]) for (const needs of ["both sites", "both bets", "whole set"] as const) {
    const s = waitWordsEasy(0.02, { until }, now, 30, needs);
    assert.deepEqual(hardWords(s), [], s);
    assert.match(s, /^Only if .*: \$100 becomes about \$102\.00 after fees/);
  }
  const ferry = sixRows().rows[2];
  assert.ok(ferry);
  assert.match(rowWaitWords(ferry, B0)!, /^\$100/);
  assert.match(rowWaitWords(ferry, B0, true)!, /^Only if you buy both sides/);
  const v = { call: "BUY YES", kind: "cross", wait: { ...w, easy: true }, edges: [{ kind: "cross", side: "yes", edge: 0.009, contracts: 400, price: 0.4, fee: 0.01, cost: 0.41, other: { venue: "polymarket", id: "p", side: "no", price: 0.57, cost: 0.581 } }] } as unknown as Parameters<typeof callWaitWords>[0];
  assert.match(callWaitWords(v, now)!, /^Only if .*With only one of the two you can lose all you pay\.$/);
});

test("the made-up winters say which case is which, with the figures of before", () => {
  for (const s of [...["nhl-spread-before", "coin-day", "wx-high", "nba-winner", "line-winner"].map(winterEasy), togetherEasy(all)!]) {
    assert.doesNotMatch(s, /no better than/);
    assert.match(s, /did, if our numbers? (is|are) right\. .* did, if the prices? (is|are) right and our numbers? (is|are) not\./);
    assert.deepEqual(hardWords(s), [], s);
  }
  assert.equal(togetherEasy([four.hockey]), null);
  const c = runCaption(madeUpRun(0.4)!);
  assert.equal(runEasy(c, four.hockey), c);
  assert.match(runEasy(c, four.weather), /as well as the past ones/);
});

test("drawn: off is as before; on, the closed cards and their four lines are the same, word for word", () => {
  const cards = (view: CardsView) => { const p = draw(BetCardsPart, { view, now: T0 }); return wordsOf(p.slice(p.indexOf("data-bet-card="), p.lastIndexOf("</dl>"))); };
  assert.equal(cards(viewOf({ easy: true, rules: {} })), cards(viewOf()));
  assert.ok(cards(viewOf()).includes("$0 of real money"));
  assert.match(wordsOf(draw(BetCardsPart, { view: viewOf(), now: T0 })), /ends in about 4 hours/);
  const on = wordsOf(draw(BetCardsPart, { view: viewOf({ easy: true }), now: T0 }));
  assert.match(on, /ends tonight at about 9:50 PM ET/);
  assert.doesNotMatch(on, /ends in about/);
  assert.doesNotMatch(draw(CardMore, { card: four.hockey, view: viewOf(), mine: null, now: T0 }), /data-easy|Overtime/);
  const more = draw(CardMore, { card: four.hockey, view: viewOf({ easy: true, winter: true, know: true, rules: { "kalshi|MADE-UP-1": "The rule line." } }), mine: null, now: T0 });
  for (const w of ["data-easy", "data-winter", "data-know", "data-run-picture", "The rule line.", "How these cards are tested"]) assert.ok(more.includes(w), w);
  const now = Date.now(), { easy: _easy, ...plain } = sixRows(now), page = (part: BestBetsPart, c: unknown = BestBets) => wordsOf(draw(c, { part }));
  assert.doesNotMatch(page(plain), /Too much now\. Good at|Only if you buy/);
  for (const part of [sixRows(now)]) { assert.match(page(part), /Too much now\. Good at/); assert.match(page(part, BestBetsToday), /Low enough now\. Good at/); }
  assert.equal(draw(BestBets, { part: sixRows(now) }).match(/<details data-row=""/g)?.length, 6, "no row is left out");
});

test("the switch: off reads no rule and gives the picture as it came; on adds the rules; a failure leaves the cards", async () => {
  const make = (on: boolean, fail = false) => {
    const asked: string[] = [];
    let value: unknown = on ? { on: true, since: "2026-12-31T00:00:00Z" } : undefined;
    const sql = { query: async (q: string, p: unknown[]) => {
      asked.push(q);
      if (/bet_rules/.test(q)) { if (fail) throw new Error("no"); return [{ venue: "kalshi", id: "MADE-UP-1", rule: GAME_RULE, terms: GAME_TERMS }]; }
      if (/^\s*insert into kv/i.test(q)) { value = JSON.parse(String(p[1])); return []; }
      return value === undefined ? [] : [{ value }];
    } } as unknown as Sql;
    return { sql, asked };
  };
  const off = make(false), view = viewOf();
  assert.equal(await withEasy(off.sql, view), view);
  assert.equal(off.asked.some((q) => /bet_rules/.test(q)), false);
  const on = make(true), got = await withEasy(on.sql, view);
  assert.equal(got.easy, true);
  assert.deepEqual(got.cards, view.cards);
  assert.match(got.rules!["kalshi|MADE-UP-1"]!, /within two weeks/);
  assert.match(got.rules!["polymarket|MADE-UP-2"]!, /We hold no rule from Polymarket/);
  const bad = await withEasy(make(true, true).sql, view);
  assert.deepEqual([bad.easy, bad.rules], [true, undefined]);
  assert.deepEqual(await rulesOf(off.sql, []), { lines: {}, held: 0 });
  const s = make(false);
  assert.equal(await easyOn(s.sql), false);
  await setEasy(s.sql, true);
  assert.equal(await easyOn(s.sql), true, "a switch just set is read again at once");
  assert.equal(EASY_SWITCH_KEY, "card20-easy");
});
