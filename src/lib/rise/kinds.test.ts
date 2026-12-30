// rise4: how often a kind counts for a company, "with results", the groups, the table's figures and the registered lines
// from made-up parts.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as A from "./after.ts";
import * as K from "./kinds.ts";
import { likeEvent } from "./like.ts";

test("a kind counts once a window, and no two windows of a company overlap", () => {
  for (const h of K.NEWS.horizons) {
    const x = K.newsOf([400, 100, 101, 100 + h - 1, 100 + h, 100 + 2 * h - 1], [], h).map((n) => n.e);
    assert.deepEqual(x.slice(0, 2), [100, 100 + h]);
    const w = K.newsOf(Array.from({ length: 300 }, (_, k) => 50 + 3 * k), [], h).map((n) => n.x);
    for (let k = 1; k < w.length; k++) assert.ok(w[k].entry > w[k - 1].entry + h - 1, "the next is bought after the last window closed");
  }
  assert.deepEqual(K.newsOf([0], [], 21), [], "no close before the first day");
});
test("the entry is the open of the session after the one the news could first move; results a session either side make it 'with results'", () => {
  const [a, b, c] = K.newsOf([100, 200, 300], [101, 198, 299], 21);
  assert.deepEqual(a, { e: 100, x: { base: 99, entry: 101, from: "filing", when: "not known" }, withResults: true });
  assert.deepEqual([b.withResults, c.withResults], [false, true]);
});
test("a later event of the same window never changes an earlier one", () => {
  assert.deepEqual(K.newsOf([100, 110, 130], [], 21)[0], K.newsOf([100], [], 21)[0]);
});

test("a stock whose filing list starts too late is never a like stock", () => {
  const T = 200, f = (v: number) => Float64Array.from({ length: T }, (_, t) => v * (1 + (t % 2) / 100)), n = 5;
  const m = { days: Array.from({ length: T }, (_, t) => String(t)), syms: ["A", "B", "C", "D", "E"], sector: Array(n).fill("Energy"), C: Array.from({ length: n }, () => f(20)), P: Array.from({ length: n }, () => f(20)), D: Array.from({ length: n }, () => f(5e6)), have: [] };
  const from = [0, 0, 0, 0, 90], pick = (e: number) => likeEvent(m, 0, e, (j) => K.seenBy(undefined, from[j], e))?.ids;
  assert.deepEqual(pick(109), [1, 2, 3]);
  assert.deepEqual(pick(110), [1, 2, 3, 4]);
  assert.deepEqual(K.seenBy([7], undefined, 100), [100], "no list at all");
});

test("groups: with results or alone; each split covers every event alone once", () => {
  const f = (move: number, dollars: number, withResults = false) => ({ move, dollars, price: 20, prior: 0, withResults }), inn = (z: ReturnType<typeof f>) => K.PARTS.filter((g) => g.in(z)).map((g) => g.id);
  for (const v of [-0.3, -0.03, 0, 0.0299, 0.03, 0.5]) for (const d of [1e6, 1e7, 1e9]) {
    const g = inn(f(v, d));
    assert.equal(g.length, 3);
    assert.equal(g[0], "alone");
    assert.deepEqual(inn(f(v, d, true)), ["results"]);
  }
  assert.equal(Object.keys(K.FRESH).length * K.PARTS.length * 2 * 2, 196);
  assert.ok(Object.keys(K.FRESH).every((k) => !(k in K.JUDGED)));
});
test("the table: shares, the middle and the ranges", () => {
  const x = K.likeThis([-0.2, -0.1, 0, 0.1, 0.3].map((r) => ({ r })));
  assert.deepEqual(x, { n: 5, rose: 0.4, fell: 0.4, mid: 0, half: [-0.1, 0.1], eightInTen: [K.pointAt([-0.2, -0.1, 0, 0.1, 0.3], 0.1), K.pointAt([-0.2, -0.1, 0, 0.1, 0.3], 0.9)] });
  assert.ok(Math.abs(K.pointAt([0, 1], 0.25) - 0.25) < 1e-12);
  assert.equal(K.likeThis([]), null);
});
test("power falls with the square root of the count, and rare news of gone companies is at least one each", () => {
  assert.ok(Math.abs(K.smallestLead(0.17, 400, 0.05) / K.smallestLead(0.17, 1600, 0.05) - 2) < 1e-9);
  assert.equal(K.goneEach(100, 80), 1);
  assert.equal(K.goneEach(1200, 100), 6);
});
test("the halves are the entry's own: before 2022 and after", () => {
  const rows: A.Row[] = Array.from({ length: 1200 }, (_, k) => ({ move: 0, prior: 0, price: 20, dollars: 5e7, month: k % 60, day: k % 60 < 30 ? "2021-12-31" : "2022-01-03", r: (k % 60 < 30 ? 0.02 : -0.03) + (k % 7 - 3) / 100, spy: 0, like: 0, likeUp: 0, likeDown: 0 })), same = (v: number) => v;
  const c = A.cellOf("alone", 21, rows, same, same, K.NEWS.half);
  assert.deepEqual(c.halves.map((z) => z.n), [600, 600]);
  assert.ok(c.halves[0].overLike > 0 && c.halves[1].overLike < 0);
});
