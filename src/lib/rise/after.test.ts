// rise3 item b: results days joined, the first sure open, what came after it, and the registered lines, on made-up markets.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as A from "./after.ts";

test("a calendar day and its filing are one event, entered at the first open that is surely after it", () => {
  assert.deepEqual(A.mergeResults([100], [101]), [{ base: 100, entry: 101, from: "both", when: "after the close" }]);
  assert.deepEqual(A.mergeResults([100], [100]), [{ base: 99, entry: 101, from: "both", when: "before or during the day" }]);
  assert.deepEqual(A.mergeResults([100], []), [{ base: 99, entry: 101, from: "calendar", when: "not known" }]);
  assert.deepEqual(A.mergeResults([], [100]), [{ base: 99, entry: 101, from: "filing", when: "not known" }]);
  assert.deepEqual(A.mergeResults([100], [104]), [{ base: 103, entry: 105, from: "both", when: "not known" }], "filed later than the calendar said: by the filing, never before it");
});
test("an early figure counts and the full report within 20 sessions does not; the next quarter does", () => {
  assert.deepEqual(A.mergeResults([100, 163], [91, 101, 164]).map((x) => x.entry), [92, 164]);
});

const T = 700, days = Array.from({ length: T }, (_, t) => new Date(Date.UTC(2019, 0, 1) + t * 86_400_000).toISOString().slice(0, 10));
type Rows = Omit<A.Market, "O"> & { O: Float64Array[] };
function market(n: number): Rows {
  const f = (x: number) => new Float64Array(T).fill(x);
  return { days, syms: Array.from({ length: n }, (_, i) => `S${i}`), sector: Array(n).fill("Technology"), C: Array.from({ length: n }, () => f(20)), O: Array.from({ length: n }, () => f(20)), P: Array.from({ length: n }, () => f(20)), D: Array.from({ length: n }, () => f(5e6)), have: [], spy: f(400), spyO: f(400) };
}
const ok = (_j: number): boolean => false, x: A.Results = { base: 199, entry: 201, from: "both", when: "before or during the day" };

test("the gain runs from the entry's open: a jump before it is a known fact, not a gain", () => {
  const m = market(5);
  for (let t = 200; t < T; t++) { m.C[0][t] = 30; m.O[0][t] = 30; }
  m.O[0][200] = 20; m.C[0][221] = 33;
  assert.ok(Math.abs((A.factsAt(m, 0, x) as A.Facts).move - 0.5) < 1e-12);
  const o = A.outAt(m, 0, x, 21, [1, 2, 3], ok, () => {}) as A.Out;
  assert.ok(Math.abs(o.r - 0.1) < 1e-12);
  assert.equal(o.like, 0);
  assert.equal((A.outAt(m, 0, x, 1, [1, 2, 3], ok, () => {}) as A.Out).r, 0, "one session is the entry's own");
});
test("a price after the window changes nothing known at the open", () => {
  const m = market(5), a = A.factsAt(m, 0, x);
  for (let t = 201; t < T; t++) m.C[0][t] = 99;
  assert.deepEqual(A.factsAt(m, 0, x), a);
});
test("left out, with the reason: held-back years, no price, a doubt, fewer than three like stocks", () => {
  const m = market(5), why: string[] = [], out = (h: number, bad = ok) => A.outAt(m, 0, x, h, [1, 2, 3], bad, (w) => why.push(w));
  const late = { ...m, days: days.map((d) => d.replace(/^2019/, "2022").replace(/^2020/, "2023")) };
  assert.equal(A.outAt(late, 0, { ...x, base: 340, entry: 342 }, 63, [1, 2, 3], ok, (w) => why.push(w)), null);
  assert.notEqual(A.outAt(late, 0, { ...x, base: 340, entry: 342 }, 5, [1, 2, 3], ok, (w) => why.push(w)), null);
  assert.equal(out(5, (j) => j === 0), null);
  assert.equal(out(5, (j) => j === 1)?.like, null, "two like stocks are not enough");
  m.C[0][205] = Number.NaN;
  assert.equal(out(5), null);
  assert.deepEqual(why, ["held-back years", "a doubtful price in the window", "no price that day"]);
});
test("groups: the three kinds of move, size, price and earlier gain each cover every event once", () => {
  const f = (move: number, dollars = 5e6, price = 20, prior: number | null = 0): A.Facts => ({ move, dollars, price, prior }), inn = (z: A.Facts, ids: string[]) => A.GROUPS.filter((g) => ids.includes(g.id) && g.in(z)).length;
  for (const v of [-0.5, -0.1, -0.05, -0.03, 0, 0.03, 0.05, 0.1, 0.4]) assert.equal(inn(f(v), ["down10", "down3", "flat", "up3", "up10"]), 1, String(v));
  for (const d of [1e6, 1e7, 1e8]) assert.equal(inn(f(0, d), ["small", "middle", "large"]), 1);
  for (const p of [-0.3, -0.2, 0, 0.2]) assert.equal(inn(f(0, 5e6, 20, p), ["ranUp", "ranFlat", "ranDown"]), 1);
  assert.equal(A.GROUPS.length, 14);
});
test("t: months that move together count as months, not as events", () => {
  const one = Array.from({ length: 40 }, (_, k) => ({ month: k, x: k % 2 ? 1.5 : -0.5 })), ten = one.flatMap((q) => Array(10).fill(q));
  const a = A.monthlyT(one, 0), b = A.monthlyT(ten, 0);
  assert.equal(b.n, 400);
  assert.ok(Math.abs(a.t - b.t) < 1e-9);
  assert.ok(Math.abs(a.t - 0.5 / (1 / Math.sqrt(39))) < 1e-9);
  assert.ok(Math.abs(A.tail(1.959964) - 0.025) < 1e-6 && Math.abs(A.tail(-1) - 0.841345) < 1e-6);
});

const rows = (up: number, n = 1200): A.Row[] => Array.from({ length: n }, (_, k) => ({ move: 0, prior: 0, price: 20, dollars: 5e7, month: k % 60, day: k % 60 < 30 ? "2015-01-01" : "2020-01-01", r: up + (k % 7 - 3) / 100, spy: 0, like: 0, likeUp: 0, likeDown: 0 })), same = (v: number) => v;
test("the registered line: a rise must clear its cost in both halves, a fall need not, few events decide nothing", () => {
  const word = (r: A.Row[], others: number[] = []) => A.judge([A.cellOf("all", 21, r, same, same)], others)[0].word;
  assert.equal(word(rows(0.02)), "holds up as a rise");
  assert.equal(word(rows(0.004)), "did not hold up", "ahead, but by less than the cost");
  assert.equal(word(rows(-0.004)), "holds up as a fall");
  assert.equal(word(rows(0.02, 600)), "too few to tell");
  assert.equal(word(rows(0.02).map((q) => (q.day < "2019" ? { ...q, r: q.r - 0.03 } : q))), "did not hold up", "one half only");
  assert.equal(word(rows(0.02).map((q) => ({ ...q, spy: 0.05 }))), "did not hold up", "ahead of like stocks but behind SPY");
});
test("companies that are gone: nothing changes when none fell to nothing; a loss is whole", () => {
  assert.equal(A.withGone(0.01, 1000, 800, 60, 0), 0.01);
  assert.ok(Math.abs(A.withGone(0, 1000, 1000, 100, 0.5) + 50 / 2000) < 1e-12);
});
