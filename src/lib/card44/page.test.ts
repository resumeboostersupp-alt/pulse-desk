// card44: the part under the cards. Off, the page is as it was to the letter; on, the cards are untouched and two folds are added. An
// old card shows its first four lines as the open card drew them; before its kind's day nothing says if it won.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fourCards } from "../card20/made-up.ts";
import { T0 } from "../kpm157/made-up.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { hardWords } from "../kpm157/words.ts";
import { tsxImports, wordsOf } from "../test-tsx.ts";
import { GROUPS, groupOf, KINDS_OF } from "./ids.ts";
import { fourOld, NOW, sooner, waiting } from "./made-up.ts";
import * as W from "./words.ts";

tsxImports();
type Any = ComponentType<Record<string, unknown>>;
const { BetCard, BetCardsPart } = await import("../../components/bet-cards.tsx") as unknown as Record<string, Any>, { CardRecord, OldCard, OldCards } = await import("../../components/past-cards.tsx") as unknown as Record<string, Any>;
const draw = (c: Any, p: Record<string, unknown>) => renderToStaticMarkup(h(c, p));
const four = fourCards(), view: CardsView = { at: new Date(T0).toISOString(), cards: [four.hockey, four.nba], past: [], why: "", when: "", soFar: { cards: 3, games: 3, over: 1 } };

test("off: not a letter differs; on: two closed folds are added below the cards and nothing else", () => {
  const off = draw(BetCardsPart, { view, now: T0 }), on = draw(BetCardsPart, { view: { ...view, find: true }, now: T0 });
  assert.ok(!off.includes(W.FIND_TITLE) && !off.includes(W.RECORD_TITLE));
  const start = on.indexOf("<div class=\"space-y-2\" data-past-cards"), end = on.indexOf("</details></div>", start) + "</details></div>".length;
  assert.ok(start > on.lastIndexOf("data-bet-card="));
  assert.equal(on.slice(0, start) + on.slice(end), off);
  assert.equal(wordsOf(on.slice(start, end)).replace(/›/g, "").replace(/\s+/g, " ").trim(), `${W.FIND_TITLE} ${W.RECORD_TITLE}`);
});

const lines = (html: string) => [...html.matchAll(/<dt[^>]*>(What|Pay up to|How much|Why)<\/dt>\s*<dd[^>]*>([^<]*)<\/dd>/g)].slice(0, 4).map((m) => [m[1], m[2]]);
test("an old card shows the first four lines as the open card drew them, with its day and hour, and says that it is old", () => {
  const old = fourOld();
  for (const k of ["hockey", "nba", "coin", "weather"] as const) {
    const html = draw(OldCard, { card: old[k], now: NOW }), words = wordsOf(html);
    assert.equal(lines(html).length, 4);
    assert.deepEqual(lines(html), lines(draw(BetCard, { card: sooner(four)[k], view, mine: null, now: NOW - 5 * 3600_000 })), k);
    assert.match(words, /As shown on January 10, 2027, \d+:\d\d PM \(New York\)/);
    assert.match(words, k === "weather" ? /Use the card above, not this one/ : /This is an old card\. Do not use it now\./);
    assert.doesNotMatch(html, /<a |<button|<input/, "nothing to press but the fold");
    assert.match(words, /We have not looked\. We check all cards of this kind once, on [A-Z][a-z]+ \d+, 202[78]\./);
    assert.doesNotMatch(words.replace(/Did it win\?/, ""), /pick was (right|wrong)|it (won|lost)\b/);
  }
  assert.match(wordsOf(draw(OldCard, { card: old.hockey, now: NOW })), /6:50 PM: We took the card back\. We said: "Too late: the game is starting or has begun\." Jan 10, 10:20 PM: The bet was over\./);
});

test("the list: newest first as handed over, cards taken back among them, and an empty day says so", () => {
  const o = fourOld(), words = wordsOf(draw(OldCards, { rows: [o.weather, o.coin, o.nba, o.hockey], now: NOW, filtered: false }));
  assert.match(words, /Weather long shots .* Still open when we last looked .* Bitcoin and Ether .* Taken back .* NBA .* The bet is over .* Hockey .* The bet is over/);
  assert.equal(wordsOf(draw(OldCards, { rows: [], now: NOW, filtered: false })), W.NONE_KEPT);
  assert.equal(wordsOf(draw(OldCards, { rows: [], now: NOW, filtered: true })), W.NONE_FOUND);
});

test("the record while every kind waits: a count, a day and why, no sum but the made-up $100", () => {
  const html = draw(CardRecord, { lines: waiting() }), words = wordsOf(html);
  for (const k of GROUPS) assert.equal(html.split(`data-record-kind="${k.id}"`).length, 2, k.id);
  assert.match(words, /Hockey 37 cards so far\. We look on July 1, 2027\./);
  assert.match(words, /Bookmakers' odds No card yet\. We look on July 8, 2028\./);
  assert.deepEqual([...new Set(words.match(/\$\d+/g))].sort(), ["$1", "$100"]);
  assert.doesNotMatch(html, /<svg|<a |<button|data-said/);
});

test("on a kind's day its figures stand in place of the count, a loss with its line going down, and the others still wait", () => {
  const said: W.KindSaid = { readOn: "2027-07-01", end: 81.4, worstFall: 24.1, goneOn: null, oneDollar: -12.35, points: [["2027-01-05", 96], ["2027-02-01", 104], ["2027-06-01", 81.4]], counted: 120, left: 3, parts: [{ name: "who wins, during the game", verdict: "did not pass", counted: 120, came: 0.4, needed: 0.45 }] };
  const html = draw(CardRecord, { lines: waiting().map((l) => (l.id === "hockey" ? { ...l, said } : l)) }), words = wordsOf(html);
  assert.match(words, /Hockey We looked on July 1, 2027\. 120 cards count\. The made-up \$100 ended at \$81\.40\. So it lost \$18\.60\./);
  assert.match(words, /40 in 100 came true\. To get the money back, about 45 in 100 had to\. It did not pass its test\./);
  assert.ok(!words.includes(W.WAIT.lead) && words.includes(W.WAIT.why));
  assert.match(words, /Bitcoin and Ether 12 cards so far\. 2 of them came after the last day of this test and will not count\. We look on January 8, 2028\./);
  assert.match(html, /<polyline points="4\.0,16\.7 101\.3,[\d.]+ 198\.7,4\.0 296\.0,76\.0"/);
});

test("easy words, every group known, and no promise", () => {
  const o = fourOld(), x = { kind: "nhl-spread-before" as const, venue: "kalshi" };
  const all = [W.FIND_TITLE, W.FIND_ABOUT, W.NONE_KEPT, W.NONE_FOUND, W.NOT_KEPT, W.NO_CHANGE, W.RECORD_TITLE, W.ON_THE_DAY_TITLE, W.ENDED_TITLE, ...Object.values(o).flatMap((c) => [W.oldNote(c, NOW), W.standsNow(c, NOW), W.shownAt(c), ...c.turns.map(W.turnWords)]),
    W.endedWords({ ...x, unitDay: "2027-01-10" }, "2027-01-11"), W.endedWords({ ...x, unitDay: "2027-01-10" }, "2027-07-01"), W.endedWords({ ...x, unitDay: "2027-06-16" }, "2027-06-17")];
  for (const s of all) { assert.deepEqual(hardWords(s), [], s); assert.doesNotMatch(s, /will win|guarantee|profit/i); }
  assert.deepEqual(GROUPS.map((k) => k.id).sort(), Object.keys(KINDS_OF).sort());
  for (const [g, kinds] of Object.entries(KINDS_OF)) for (const k of kinds) assert.equal(groupOf(k), g);
});
