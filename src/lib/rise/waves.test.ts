import assert from "node:assert/strict";
import { test } from "node:test";
import type { Board } from "./like.ts";
import * as W from "./waves.ts";

const T = 80;
/** Stocks at $20 trading $50M a day, each with its own small wobble; `set` puts moves in. */
function board(n: number, set: (c: Float64Array[]) => void = () => {}): Board {
  const C = Array.from({ length: n }, (_, i) => Float64Array.from({ length: T }, (_, t) => 20 * (1 + 0.01 * Math.sin(t * 1.7 + i))));
  set(C);
  return { days: Array.from({ length: T }, (_, t) => `d${String(t).padStart(3, "0")}`), syms: C.map((_, i) => `S${i}`), sector: C.map(() => "Tech"), C, P: C, D: C.map(() => new Float64Array(T).fill(5e7)), have: [] };
}
const flat = new Float64Array(T).fill(100), from = (c: Float64Array, t: number, k: number) => { for (let u = t; u < T; u++) c[u] *= k; };
const after = (d: number) => ({ base: d, entry: d + 1, from: "both" as const, when: "after the close" as const });

test("a jump is read at the close by which the market had answered, one session later where only the day is held", () => {
  assert.equal(W.answered(after(70)), 71);
  assert.equal(W.answered({ base: 69, entry: 71, from: "calendar", when: "not known" }), 71);
  const b = board(3, (c) => from(c[0], 71, 1.2)), x = W.leadersOf(b, flat, 0, [after(70)], [71, 75]);
  assert.equal(x.length, 1, "the news of the same session is the results' own, and session 75 did not jump");
  assert.equal(x[0].cause, "results");
  assert.ok(x[0].move > 0.15);
  assert.equal(W.leadersOf(b, flat, 1, [after(70)], []).length, 0);
});
test("leaders of one industry on one day are one wave; a jump and a drop the same day are none; a second within five sessions is marked", () => {
  const b = board(6), ind = ["a", "a", "a", "a", "b", null], L = (i: number, z: number, move: number): W.Leader => ({ i, base: z - 1, z, move, cause: "news" }), why: string[] = [];
  const w = W.wavesOf(b, ind, [L(0, 40, 0.2), L(1, 40, 0.3), L(2, 44, 0.15), L(0, 60, 0.2), L(1, 60, -0.2), L(4, 41, 0.2), L(5, 41, 0.2)], (k) => why.push(k));
  assert.deepEqual(w.map((x) => [x.z, x.industry, x.leaders.length, x.again]), [[40, "a", 2, false], [41, "b", 1, false], [44, "a", 1, true]]);
  assert.deepEqual(why.sort(), ["a jump and a drop the same day", "industry not known"]);
  assert.equal(w[0].size, 4);
});
test("followers: same industry, no news of their own, and nothing after the close of the day changes them", () => {
  const ind = ["a", "a", "a", "a", "b"], make = (k: number) => board(5, (c) => { from(c[0], 40, 1.3); from(c[1], 40, 1.05); from(c[2], 41, k); }), wave = (b: Board) => W.wavesOf(b, ind, W.leadersOf(b, flat, 0, [], [40]))[0];
  const quiet = (j: number) => j !== 3, b = make(1), f = W.followersOf(b, flat, ind, wave(b), quiet);
  assert.deepEqual(f.map((x) => x.j), [1, 2]);
  assert.ok(f[0].own > 0.03 && Math.abs(f[1].own) < 0.03);
  const c = make(3);
  assert.deepEqual(W.followersOf(c, flat, ind, wave(c), quiet), f);
  const g = (id: string) => W.GROUPS.find((x) => x.id === id) as (typeof W.GROUPS)[number], facts = { way: 1 as const, jump: 0.3, own: f[0].own, heavier: 1, size: 4, again: false };
  assert.deepEqual(["all", "big", "heavier", "still", "moved", "few", "again"].map((id) => g(id).in(facts)), [true, true, false, false, true, true, false]);
  assert.equal(g("moved").in({ ...facts, way: -1 }), false);
});
test("the line needs the corrected p, both halves, and enough days", () => {
  const h = (x: number, days = 200) => ({ calls: 900, days, overLike: x, overSpy: x }), w = (p: number, q: number, a: number, b: number, days = 200) => W.wordOf({ p, halves: [h(a, days), h(b, days)] }, { p: q, halves: [h(a, days), h(b, days)] });
  assert.equal(w(0.01, 1, 0.01, 0.01), "holds up as a rise");
  assert.equal(w(0.01, 1, 0.01, -0.01), "did not hold up");
  assert.equal(w(1, 0.01, -0.01, -0.02), "holds up as a fall");
  assert.equal(w(0.2, 1, 0.01, 0.01), "did not hold up");
  assert.equal(w(0.01, 1, 0.01, 0.01, 99), "too few to tell");
});
