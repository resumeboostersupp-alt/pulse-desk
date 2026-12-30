import assert from "node:assert/strict";
import { test } from "node:test";
import * as C from "./crashes.ts";
import type { Board } from "./like.ts";

const steps = (...s: Array<[number, number]>): number[] => { const c = [100]; for (const [to, n] of s) { const a = c[c.length - 1]; for (let i = 1; i <= n; i++) c.push(a + ((to - a) * i) / n); } return c; };

test("a fall opens at 10% under the high, turns at 7% over the lowest close so far, once a low, and ends at the old high", () => {
  const c = steps([120, 20], [100, 10], [108, 4], [90, 9], [130, 20]), f = C.fallsOf(c);
  assert.equal(f.length, 1);
  assert.equal(f[0].high, 20);
  assert.equal(f[0].crossed, 26, "108 is exactly 10% under 120");
  assert.equal(c[f[0].low], 90);
  assert.equal(f[0].turns.length, 2, "one for each new low");
  assert.ok(f[0].turns.every((t, i) => c[t] >= 1.07 * [100, 90][i] && c[t - 1] < 1.07 * [100, 90][i]));
  assert.ok(c[f[0].back as number] >= 120 && c[(f[0].back as number) - 1] < 120);
  assert.ok(Math.abs(f[0].depth + 0.25) < 1e-12);
});
test("9.9% is no fall, a missing day is passed over, and a fall not over has no end", () => {
  assert.equal(C.fallsOf(steps([120, 20], [108.2, 10], [130, 10])).length, 0);
  const c = steps([120, 20], [96, 12]); c[25] = Number.NaN;
  const f = C.fallsOf(c);
  assert.equal(f.length, 1); assert.equal(f[0].back, null); assert.equal(f[0].low, c.length - 1);
});
test("what is known at a turn does not change with later prices", () => {
  const spy = steps([120, 300], [100, 20], [110, 5], [80, 10], [130, 80]), T = spy.length, f = C.fallsOf(spy)[0], a = f.turns[0];
  const mk = (later: number): Board => { const c = Float64Array.from(spy, (x, t) => (t > a ? later : x * (1 + 0.02 * Math.sin(t)))); return { days: [], syms: ["A"], sector: ["x"], C: [c], P: [c], D: [new Float64Array(T).fill(1e7)], have: [] }; };
  const p = C.traitsAt(mk(1), spy, 0, f, a, 100), q = C.traitsAt(mk(500), spy, 0, f, a, 100);
  assert.deepEqual(p, q);
  assert.ok(p.fell < 0 && p.bounced > 0 && p.wild > 0 && Number.isFinite(p.ledLast) && p.ownLow > 0);
  assert.ok(Number.isNaN(C.traitsAt(mk(1), spy, 0, f, a, a - 10).ledLast), "63 sessions had not passed");
  assert.ok(C.lowBy(spy, f, a) <= a && spy[C.lowBy(spy, f, a)] > spy[f.low], "the later, lower low is not known");
});
test("places and their correlation", () => {
  assert.deepEqual(C.places([3, 1, 3, 0]), [2.5, 1, 2.5, 0]);
  const x = Array.from({ length: 40 }, (_, i) => i);
  assert.equal(C.together(x, x.map((v) => v ** 3))?.r, 1);
  assert.equal(C.together(x, x.map((v) => -v))?.r, -1);
  assert.equal(C.together(x.slice(0, 29), x.slice(0, 29)), null);
});
test("a trait is chosen only with one direction in every fall that could be read, two at least, and three at most", () => {
  const p = C.choose([{ fell: -0.2, wild: 0.1, price: 0.05, traded: 0.01, bounced: 0.3 }, { fell: -0.1, wild: 0.2, price: -0.05, traded: 0.02 }, { fell: -0.3, wild: 0.1, price: 0.05, traded: 0.01, ledLast: 0.4 }]);
  assert.deepEqual(p.map((q) => [q.trait, q.side]), [["fell", "low"], ["wild", "high"]]);
  assert.equal(C.choose([{ fell: 1, wild: 1, price: 1, traded: 1 }, { fell: 1, wild: 1, price: 1, traded: 1 }]).length, 3);
});
test("the fifth at one end, names breaking ties", () => {
  const v = [5, 5, 1, 9, Number.NaN, 2, 3, 4, 6, 7, 8];
  assert.deepEqual(C.fifth(v.map((_, i) => i), (i) => v[i], (i) => `n${i}`, "high"), [3, 10]);
  assert.deepEqual(C.fifth(v.map((_, i) => i), (i) => v[i], (i) => `n${i}`, "low"), [2, 5]);
});
