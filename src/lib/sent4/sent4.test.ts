import assert from "node:assert/strict";
import { test } from "node:test";
import { adjustedR2, countMarket, ranks, spells, weeksOf, yearsNeeded, type Week } from "./count.ts";
import { closeAt, moveBefore, placeOf, stepOf, weekMeans, type DayValue } from "./rule.ts";

const day = (n: number) => new Date(Date.UTC(2010, 0, 5) + n * 86_400_000).toISOString().slice(0, 10);

test("sent4: a place is the share of earlier readings that were lower, and none is given on too little past", () => {
  assert.equal(placeOf([1, 2, 3, 4], 3, 4), 0.625);
  assert.equal(placeOf([1, 2, 3], 3, 4), null);
  assert.deepEqual([0.1, 0.11, 0.89, 0.9].map(stepOf), ["less", "usual", "usual", "more"]);
});

test("sent4: the move before ends on the reading's own day and never looks past it", () => {
  const closes: DayValue[] = [[day(0), 100], [day(28), 110], [day(29), 500]];
  assert.ok(Math.abs(moveBefore(closes, day(28))! - 0.1) < 1e-12);
  assert.equal(moveBefore(closes, day(20)), null, "the last close is more than five days old");
  assert.equal(closeAt(closes, Date.parse(`${day(3)}T00:00:00Z`)), 100);
});

test("sent4: a seven-day mean needs seven days in a row", () => {
  const xs: DayValue[] = [0, 1, 2, 3, 4, 5, 6, 8].map((n) => [day(n), n]);
  assert.deepEqual(weekMeans(xs), [[day(6), 3]]);
});

test("sent4: the share is all of a reading made from its moves and nothing of one made by lot; ties share a rank", () => {
  assert.deepEqual(ranks([3, 1, 3]), [2.5, 1, 2.5]);
  const n = 400, x = (k: number) => Array.from({ length: n }, (_, i) => ((i * k) % 401) / 401);
  const a = x(7), b = x(53), c = x(151);
  assert.ok(adjustedR2(a.map((v, i) => v + 2 * b[i]! - c[i]!), [a, b, c]) > 0.999);
  assert.ok(Math.abs(adjustedR2(x(211), [a, b, c])) < 0.1);
});

test("sent4: a price after the frame is refused; spells of one side within 28 days are one; a test opens only when a year is enough", () => {
  assert.throws(() => weeksOf([], [["2023-01-03", 1]]));
  const w = (n: number, place: number): Week => ({ day: day(n), place, moves: [place - 0.5, 0, 0] });
  const ws = [w(0, 0.95), w(7, 0.5), w(21, 0.95), w(56, 0.95), w(63, 0.05)];
  assert.equal(spells(ws), 3);
  const row = countMarket("x", "positions", ws);
  assert.equal(row.share, null, "five weeks are too few");
  assert.deepEqual([row.unusual, row.unusualAfterMove], [4, 4]);
  assert.equal(yearsNeeded([{ ...row, moveSd: 10, spellsYear: 3 }]).open, false);
  assert.equal(yearsNeeded([{ ...row, moveSd: 10, spellsYear: 3 }]).needed, 196);
});
