import { test } from "node:test";
import assert from "node:assert/strict";
import { breadthLine, breadthOf, sparkOf } from "./kpi.ts";

const q = (symbol: string, change: number, price = 10, asOf?: number) => ({ id: symbol, symbol, name: symbol, price, change, asOf });

test("breadth: counts, the middle move, best and worst", () => {
  const b = breadthOf([q("A", 0.02, 10, 5), q("B", -0.01, 10, 9), q("C", 0), q("D", 0.05), q("E", -0.03)]);
  assert.equal(b.priced, 5);
  assert.deepEqual([b.up, b.down, b.flat], [2, 2, 1]);
  assert.equal(b.median, 0);
  assert.equal(b.best?.symbol, "D");
  assert.equal(b.worst?.symbol, "E");
  assert.equal(b.newest, 9);
});

test("breadth: an even count takes the mean of the middle two; unpriced names are left out", () => {
  const b = breadthOf([q("A", 0.01), q("B", 0.03), q("C", 0.02, 0), q("D", Number.NaN)]);
  assert.equal(b.priced, 2);
  assert.ok(Math.abs((b.median ?? 0) - 0.02) < 1e-12);
});

test("a move past 90% is counted as up but never headlined", () => {
  const b = breadthOf([q("SPLIT", 4.0), q("A", 0.03)]);
  assert.equal(b.up, 2);
  assert.equal(b.best?.symbol, "A");
});

test("words and spark", () => {
  assert.equal(breadthLine(breadthOf([])), "No prices yet");
  assert.equal(breadthLine(breadthOf([q("A", 0.01), q("B", -0.01), q("C", 0.02)])), "67% of 3 priced up");
  assert.deepEqual(sparkOf([{ c: 1 }, { c: Number.NaN }, { c: 3 }], 2), [3]);
  assert.deepEqual(sparkOf(null), []);
});
