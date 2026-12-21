// learn7: the filings inputs' join (fund-join.ts). node --experimental-strip-types --test src/lib/learn/fund-join.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { pickFund, type FundRow } from "./fund-join.ts";

const NAMES = ["fscore", "accruals"];
// a 10-Q with figures at 10, a results release at 40 (text only), a 10-Q at 100, an event row at 120
const ROWS: FundRow[] = [
  [10, { fscore: 6, accruals: -0.02, tone: 0.1 }],
  [40, { tone: 0.3 }],
  [100, { fscore: 7 }],
  [120, {}],
];
const read = (m: number, join: "latest-row" | "per-input", maxAge = 130) => {
  const out = new Float64Array(2).fill(NaN);
  const n = pickFund(ROWS, m, NAMES, maxAge, out, 0, join);
  return { n, v: [...out].map((x) => (Number.isNaN(x) ? null : x)) };
};

test("latest-row: every input from the newest row alone (the join the scored entries used)", () => {
  assert.deepEqual(read(5, "latest-row"), { n: 0, v: [null, null] });
  assert.deepEqual(read(10, "latest-row"), { n: 2, v: [6, -0.02] });
  assert.deepEqual(read(39, "latest-row"), { n: 2, v: [6, -0.02] });
  // the results release hides the 10-Q's figures
  assert.deepEqual(read(40, "latest-row"), { n: 0, v: [null, null] });
  assert.deepEqual(read(100, "latest-row"), { n: 1, v: [7, null] });
  assert.deepEqual(read(125, "latest-row"), { n: 0, v: [null, null] });
});

test("per-input: each input takes its own latest value inside the age limit", () => {
  assert.deepEqual(read(40, "per-input"), { n: 2, v: [6, -0.02] });
  assert.deepEqual(read(125, "per-input"), { n: 2, v: [7, -0.02] });
  // the age limit counts from each value's own row: accruals (row 10) is past 130 sessions at 141
  assert.deepEqual(read(141, "per-input"), { n: 1, v: [7, null] });
  assert.deepEqual(read(231, "per-input"), { n: 0, v: [null, null] });
  // never a row from after the decision date
  assert.deepEqual(read(99, "per-input"), { n: 2, v: [6, -0.02] });
});

test("both joins write at the given offset only and read numbers only", () => {
  const out = new Float64Array(5).fill(NaN);
  pickFund([[0, { fscore: "x", accruals: null }], [1, { fscore: "8" }]], 3, NAMES, 130, out, 3, "per-input");
  assert.deepEqual([...out].map((x) => (Number.isNaN(x) ? null : x)), [null, null, null, 8, null]);
});
