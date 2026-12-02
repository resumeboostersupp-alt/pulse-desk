import { test } from "node:test";
import assert from "node:assert/strict";
import { favouriteRows, favouriteTotals } from "./wrong-record.ts";

const bands = [
  { from: 0, to: 0.1, n: 100, said: 0.02, came: 0.03 },
  { from: 0.1, to: 0.2, n: 0, said: 0, came: 0 },
  { from: 0.5, to: 0.6, n: 50, said: 0.55, came: 0.5 },
  { from: 0.8, to: 0.9, n: 10, said: 0.85, came: 0.9 },
  { from: 0.9, to: 1, n: 300, said: 0.97, came: 0.96 },
];

test("a cheap 'yes' band and the dear 'yes' band mirror into one favourite band", () => {
  const rows = favouriteRows(bands);
  assert.deepEqual(rows.map((r) => [r.from, r.to, r.n]), [[0.9, 1, 400], [0.8, 0.9, 10], [0.5, 0.6, 50]]);
  const top = rows[0];
  // 300 "yes" favourites said 3% lose and 4% did; 100 "no" favourites said 2% lose and 3% did.
  assert.ok(Math.abs(top.saidLose - (300 * 0.03 + 100 * 0.02) / 400) < 1e-12);
  assert.ok(Math.abs(top.lost - (300 * 0.04 + 100 * 0.03) / 400) < 1e-12);
  assert.ok(top.se > 0 && Number.isFinite(top.z));
});

test("an empty mirror band is left out, and a band with no bets gives no row", () => {
  const rows = favouriteRows([{ from: 0.8, to: 0.9, n: 0, said: 0, came: 0 }, { from: 0.1, to: 0.2, n: 0, said: 0, came: 0 }]);
  assert.equal(rows.length, 0);
});

test("totals weight each band by its bets", () => {
  const t = favouriteTotals(favouriteRows(bands));
  assert.equal(t.n, 460);
  assert.ok(Math.abs(t.lost - (400 * ((300 * 0.04 + 100 * 0.03) / 400) + 10 * 0.1 + 50 * 0.5)) < 1e-9);
});
