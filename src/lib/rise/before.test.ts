// rise9: what could be seen at a close (before.ts): the clock of every condition, the draw, the comparison and the words.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import * as F from "./before.ts";
import * as W from "./before-words.ts";
import { beforeOf } from "./beside.server.ts";
const B = F.BEFORE;
const flat = (n: number, v = 10) => new Float64Array(n).fill(v);

test("the draw: one day in every run of five sessions, the same each time", () => {
  for (let b = 0; b < 200; b++) { const a = F.drawn(3, b); assert.ok(a >= b * 5 && a < b * 5 + 5); assert.equal(a, F.drawn(3, b)); }
  const seen = [0, 0, 0, 0, 0]; for (let i = 0; i < 400; i++) for (let b = 0; b < 25; b++) seen[F.drawn(i, b) - b * 5]++;
  assert.ok(seen.every((n) => n > 1800 && n < 2200), String(seen));
});

test("a paper public after the close of the day is not seen on that day", () => {
  const c = flat(400), at = (p: Partial<F.Papers>, a: number, open = 0) => F.papersAt({ since: 0, ...p }, c, c, a, open);
  assert.equal(at({ results: [201] }, 200).results, -1, "nothing known yet"); assert.equal(at({ results: [201] }, 201).results, 1); assert.equal(at({ results: [201] }, 205).results, 1); assert.equal(at({ results: [201] }, 206).results, 0);
  assert.equal(at({ activist: [201] }, 200).activist, 0); assert.equal(at({ activist: [201] }, 201).activist, 1); assert.equal(at({ activist: [201] }, 222).activist, 0);
  assert.equal(at({ forms: [200, 200, 201] }, 200).insiders, 0); assert.equal(at({ forms: [200, 200, 201] }, 201).insiders, 1); assert.equal(at({ forms: [200, 200, 201] }, 210).insiders, 0);
  // due: its own habit, not a calendar; the next results are never looked at
  assert.deepEqual([57, 58, 62, 63].map((k) => at({ results: [100, 100 + k + 1] }, 100 + k).due), [0, 1, 1, 0]);
});

test("a share count is used from the day it was filed, on one share basis, and an odd one is no answer", () => {
  const c = flat(400), p = flat(400), at = (shares: F.Papers["shares"], a: number, price = p) => F.papersAt({ since: 0, shares }, c, price, a, 0).sold;
  const two = [[100, 90, 1000], [160, 150, 1100]] as const;
  assert.equal(at(two, 159), -1, "only one known"); assert.equal(at(two, 160), 1); assert.equal(at(two, 222), 1); assert.equal(at(two, 223), -1, "a quarter old");
  assert.equal(at([[100, 90, 1000], [160, 150, 1040]], 170), 0); assert.equal(at([[100, 90, 1000], [160, 150, 4000]], 170), -1);
  // a two for one split between the counts: twice the shares at half the price is nothing sold
  const split = p.map((_, t) => (t < 120 ? 20 : 10)); assert.equal(at([[100, 90, 1000], [160, 150, 2000]], 170, split), 0);
});

test("filings not held, or only held in the closed years, are not known; never 'not there'", () => {
  const c = flat(400), none = F.papersAt({ since: Infinity }, c, c, 200, 0);
  assert.deepEqual(Object.values(none), [-1, -1, -1, -1, -1]);
  const near = F.papersAt({ since: 0, results: [195], activist: [195], forms: [195, 195, 195], shares: [[150, 140, 1000], [195, 190, 1100]] }, c, c, 200, 198);
  assert.deepEqual(Object.values(near), [-1, -1, -1, -1, -1], "all of it from before the first open session");
});

test("new to the market: the start of our own history is not a listing, and a listing in the closed years is not read", () => {
  assert.equal(F.freshAt(3, 100, 0, 0, 2000), 0); assert.equal(F.freshAt(100, 300, 0, 0, 2000), 1); assert.equal(F.freshAt(100, 350, 0, 0, 2000), 0);
  assert.equal(F.freshAt(1990, 2510, 2500, 0, 2000), 0); assert.equal(F.freshAt(2200, 2600, 2500, 0, 2000), -1); assert.equal(F.freshAt(2200, 2750, 2500, 0, 2000), 0); assert.equal(F.freshAt(2510, 2600, 2500, 0, 2000), 1);
});

test("what followed: the first close 15% away on either side, within 63 sessions, from the close of the day", () => {
  const c = flat(200, 100); c[103] = 116; c[110] = 84;
  assert.deepEqual(F.after(c, 100), { up: 3, down: 10 }); assert.deepEqual(F.after(c, 103), { up: 0, down: 7 }, "100 is no 15% fall from 116; 84 is"); c[110] = 100; assert.deepEqual(F.after(c, 39), { up: 0, down: 0 }, "64 sessions on is too late");
  assert.deepEqual(F.after(c, 40), { up: 63, down: 0 });
});

test("the fit finds weights put into made-up days", () => {
  const n = 40_000, X = Array.from({ length: 3 }, (_, k) => Float64Array.from({ length: n }, (_, r) => (k ? 4 * F.lotOf(k, r, 1) - 2 : 1))), w = [-2, 0.8, -0.5];
  const y = Uint8Array.from({ length: n }, (_, r) => (F.lotOf(9, r, 2) < F.chance(w, X.map((x) => x[r])) ? 1 : 0)), got = F.fit(X, y);
  w.forEach((v, k) => assert.ok(Math.abs(got[k] - v) < 0.06, `${k}: ${got[k]}`));
});

test("like days are of the same month and the same base chance; a month without any is left out", () => {
  const month = [1, 1, 1, 1, 2, 2], band = [0, 0, 0, 0, 0, 0], p = [0.2, 0.1, 0.1, 0.1, 0.1, 0.1], y = [1, 1, 0, 0, 1, 1], flag = [1, 0, 0, 0, 1, 1];
  const t = F.beside(flag, y, p, month, band, month);
  assert.equal(t.n, 1); assert.equal(t.seen, 1); assert.ok(Math.abs(t.like - (1 / 3) * 2) < 1e-12, "a third of like days, at twice the base chance");
  assert.equal(F.beside([-1, 0, 0, 0, -1, -1], y, p, month, band, month).n, 0);
  const bands = F.bandsOf(new Float64Array(40).fill(1), Float64Array.from({ length: 40 }, (_, r) => r)); assert.deepEqual([bands[0], bands[1], bands[2], bands[39]], [0, 0, 1, 19]);
});

test("the p of a t, against known values", () => {
  for (const [t, df, p] of [[2.262157, 9, 0.05], [2.750, 30, 0.01], [12.7062, 1, 0.05], [-2.262157, 9, 0.05]]) assert.ok(Math.abs(F.pOfT(t, df) - p) < 2e-4, `${t} ${df}`);
  assert.equal(F.pOfT(0, 9), 1);
});

test("the words follow the registered lines, and a condition that brings falls as well is no pointer to a rise", () => {
  const c = { n: 5000, rises: 300, likeRises: 200, falls: 200, likeFalls: 200, lift: 1.5, fallLift: 1, p: 1e-6, fallP: 0.5, parts: [1.4, 1.6], fallParts: [1, 1], tilt: 1.5, tiltFrom: 1.2 };
  assert.equal(F.wordOf(c), "points to a rise");
  assert.equal(F.wordOf({ ...c, likeRises: 99 }), "too few to tell");
  assert.equal(F.wordOf({ ...c, fallLift: 1.45, tilt: 1.03 }), "a bigger move, not a direction");
  assert.equal(F.wordOf({ ...c, tiltFrom: 0.99 }), "a bigger move, not a direction");
  assert.equal(F.wordOf({ ...c, p: 0.002 }), "adds nothing we can measure"); assert.equal(F.wordOf({ ...c, parts: [1.05, 1.9] }), "adds nothing we can measure"); assert.equal(F.wordOf({ ...c, lift: 1.24 }), "adds nothing we can measure");
  assert.equal(B.looks, F.SIGNS.length * B.horizons.length);
});

test("the figures on the page are the study's own", () => {
  const read = (f: string) => JSON.parse(readFileSync(new URL(`../../../research/rise/${f}.json`, import.meta.url), "utf8")), b = read("round9-back"), r = read("round9"), of = (id: string) => b.facts.find((x: { id: string }) => x.id === id);
  assert.equal(W.ALL.rises, b.rises);
  for (const k of ["swing", "up", "down", "due"] as const) assert.deepEqual(W.ALL[k], { seen: of(k).shareCompared, usual: of(k).usual });
  const { rises, likeRises, falls, likeFalls } = r.signs.due.at["5"].per1000; assert.deepEqual(W.ALL.dueDays, { rises, likeRises, falls, likeFalls });
  assert.ok(Object.values(r.signs).every((s) => (s as { word: string }).word !== "points to a rise"), "the sentence that nothing pointed to a rise");
  assert.equal(Object.keys(r.signs).length, 7); assert.deepEqual(W.FACTS.slice(3).map((f) => f.id), F.SIGNS.map((s) => s.id)); assert.equal(new Set(W.FACTS.map((f) => f.letter)).size, 10);
});
test("a stock's own paragraph: counted, plain, and no advice", () => {
  assert.equal(W.ownBefore("ABC", null), null);
  assert.equal(W.ownBefore("ABC", { rises: 5, there: { w: 3, e: 1, u: 2 } }), "At the close before ABC's 5 big rises we could check: it was already among the fifth of stocks that swing the most (3 times), it had risen 15% or more in the month before (twice) and results were due within five sessions, going by its last ones (once).");
  assert.equal(W.ownBefore("ABC", { rises: 1, there: { e: 1 } }), "At the close before the one big rise of ABC we could check: results were due within five sessions, going by its last ones.");
  assert.match(W.ownBefore("ABC", { rises: 2, there: {} }) ?? "", /none of the ten things/);
  const all = beforeOf("AAOI"); assert.ok(all && all.rises > 5 && all.there.w <= all.rises); assert.equal(beforeOf("NOSUCH"), null);
  for (const t of [W.allBefore, W.bothWays]) assert.doesNotMatch(t, /NaN|undefined|Infinity|\bbuy\b|\bsell\b|signal|likely to/i);
});
