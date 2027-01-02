// card45: what the line says, when it may stand, when the page asks, what the device keeps, and the cards a page reads only once. Made-up cards.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fourCards } from "../card20/made-up.ts";
import { T0 } from "../kpm157/made-up.ts";
import { hardWords } from "../kpm157/words.ts";
import type { CardsView } from "../kpm157/store.server.ts";
import { forgetCards, heldCards, readCards } from "./held.ts";
import * as L from "./line.ts";

const MIN = 60_000, four = Object.values(fourCards()), iso = (t: number) => new Date(t).toISOString();
const card = (key: string, left: number, what = "Will the Bears beat the Foxes?"): L.LineCard => ({ key, what, until: iso(T0 + left * MIN) });

test("only open practice cards, the first to run out first; never a PASS, a DONE, a BET or one past its time", () => {
  const open = L.lineCards(four, T0);
  assert.equal(open.length, four.filter((c) => c.state === "PRACTICE ONLY").length);
  assert.ok(open.length > 1 && open.every((c, i) => i === 0 || c.until >= open[i - 1].until));
  for (const state of ["PASS", "DONE", "BET"] as const) assert.deepEqual(L.lineCards(four.map((c) => ({ ...c, state })), T0), []);
  assert.deepEqual(L.lineCards(four, T0 + 3 * 24 * 60 * MIN), []);
  for (const c of four) { const u = L.untilOf(c); assert.ok(u <= Date.parse(c.goodUntil) && u <= Date.parse(c.endsAt!)); assert.ok(!L.lineCards([c], u).length); }
});

test("the words: what, practice only, until when, $0; no push, no count of missed cards, no hard word", () => {
  const one = L.lineWords([card("a", 30)]), two = L.lineWords([card("a", 30), card("b", 40), card("c", 50)]);
  assert.match(one, /^A practice bet card is open, with made-up money: Will the Bears beat the Foxes\? The card is up to date until \d+(:\d\d)? [ap]\.m\. New York time\. No real money is used \(\$0\)\.$/);
  assert.ok(two.startsWith(one) && two.endsWith(" 2 more cards are open."));
  assert.match(L.saidWords([card("a", 30)]), /^Practice only\. /);
  assert.deepEqual([L.lineWords([]), L.saidWords([])], ["", ""]);
  for (const s of [one, two, L.BADGE, L.SEE, L.CLOSE, L.TURN_OFF, L.SETTING, L.SETTING_NOTE, L.LINE_LABEL]) {
    assert.doesNotMatch(s, /hurry|now or|last chance|miss|only \d+ min|don't wait|win\b|streak|!/i, s);
    assert.deepEqual(hardWords(s), [], s);
  }
});

test("when the page asks: three moments a half hour, each while the database is awake, also over midnight", () => {
  const h = Date.UTC(2031, 11, 31, 23, 30), at = (m: number) => h + m * MIN;
  assert.deepEqual([0, 7, 9, 12, 29].map((m) => (L.nextAsk(at(m)) - h) / MIN), [7, 9, 12, 37, 37]);
  for (const spread of [0, 0.5, 1]) for (let m = 0; m < 60; m++) { const t = L.nextAsk(at(m), spread); assert.ok(t > at(m) && L.awake(t), `${m}`); }
  assert.deepEqual([0, 13.9, 14, 29.9].map((m) => L.awake(at(m))), [true, true, false, false]);
  assert.deepEqual([L.missedAsk(at(1), at(6)), L.missedAsk(at(1), at(8)), L.missedAsk(at(13), at(36)), L.missedAsk(at(13), at(38))], [false, true, false, true]);
});

test("closed is over for good, off is off, and no line begins with under five minutes left though one that stands may stay", () => {
  const cards = [card("a", 4), card("b", 30)], keys = (k: L.Kept, standing?: Set<string>) => L.toTell(cards, k, T0, standing).map((c) => c.key);
  assert.deepEqual(keys(L.NONE), ["b"]);
  assert.deepEqual(keys(L.NONE, new Set(["a"])), ["a", "b"]);
  const closed = L.mark(L.NONE, "over", ["b"], T0), back = L.readKept(JSON.stringify(closed), T0 + 60 * MIN);
  assert.deepEqual(keys(back), []);
  assert.deepEqual(L.toTell([card("b", 200)], back, T0 + 60 * MIN), [], "a later look at the same card does not bring it back");
  assert.deepEqual(keys({ ...L.NONE, off: true }, new Set(["a", "b"])), []);
});

test("the device's memory: nonsense reads as nothing, old marks go, and it never grows past its ceiling", () => {
  for (const raw of [null, "", "{", "3", "[]", '{"over":[1],"said":"x","off":"yes"}']) assert.deepEqual(L.readKept(raw, T0), L.NONE);
  const many = L.mark(L.NONE, "over", Array.from({ length: 500 }, (_, i) => `k${i}`), T0);
  assert.equal(Object.keys(many.over).length, L.LINE.keepMost);
  assert.deepEqual(L.readKept(JSON.stringify(many), T0 + 11 * 24 * 60 * MIN).over, {});
});

test("the cards are read once for two parts of a page, again for its timer, and a failed read is not kept", async () => {
  forgetCards();
  let n = 0;
  const view = { line: true, cards: [] } as unknown as CardsView, read = async () => { n++; return view; };
  const [a, b] = await Promise.all([readCards(read, T0), readCards(read, T0 + 10)]);
  assert.ok(a === view && b === view && n === 1);
  await readCards(read, T0 + 19_000); assert.equal(n, 1);
  await readCards(read, T0 + 19_000, true); assert.equal(n, 2);
  await readCards(read, T0 + 60_000); assert.equal(n, 3);
  assert.equal(heldCards(T0 + 61_000), view);
  assert.equal(heldCards(T0 + 60_000 + 3 * MIN), null);
  forgetCards();
  await assert.rejects(readCards(async () => { throw new Error("no"); }, T0));
  await readCards(async () => ({ cards: [] }) as unknown as CardsView, T0 + 1);
  assert.equal(heldCards(T0 + 2), null, "nothing is drawn early while the switch is off");
  forgetCards();
});
