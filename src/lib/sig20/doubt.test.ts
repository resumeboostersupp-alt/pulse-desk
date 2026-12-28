// The registered checks on made-up rows, and the quality and value scores with doubtful rows left out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { besideVerdict, doubtsOf } from "./doubt.ts";

const ENDS = ["2024-03-31", "2024-06-30", "2024-09-30", "2024-12-31", "2025-03-31"];
const of = (sales: Array<number | null>) => doubtsOf(sales.map((s, i) => ({ end: ENDS[i], sales: s })));

test("each check fires on its own shape and on nothing near it", () => {
  assert.deepEqual(of([100, 101, 102, 103, 104]), [null, null, null, null, null]);
  assert.deepEqual(of([100, 0, 100, -5, 100]), [null, "zero or below", null, "zero or below", null]);
  assert.equal(of([100, 100, 49, 100, 100])[2], "under half of both neighbours");
  assert.equal(of([100, 100, 51, 100, 100])[2], null);
  assert.equal(of([100, 100, 49, 60, 60])[2], null, "a true fall stays");
  assert.equal(of([100, 100, 120, 60, 60])[2], "jump then fall");
  assert.equal(of([100, 100, 120, 97, 97])[2], null, "over 0.8 of the jump");
  assert.equal(of([100, 100, 200, 110, 110])[2], null, "not back below where it was");
  assert.equal(of([null, 49, 100, null, 49])[1], null, "both neighbours are needed");
});

test("a neighbour is read at its last filed value, and one too far away is none", () => {
  const rows = [{ end: ENDS[0], sales: 100 }, { end: ENDS[1], sales: 40 }, { end: ENDS[2], sales: 10 }, { end: ENDS[2], sales: 100 }];
  assert.deepEqual(doubtsOf(rows), [null, "under half of both neighbours", null, null]);
  assert.deepEqual(doubtsOf([{ end: "2023-01-31", sales: 100 }, { end: ENDS[1], sales: 40 }, { end: ENDS[2], sales: 100 }]), [null, null, null]);
});

test("the page says so when the two readings disagree, and only a pass in both is support", () => {
  const cell = (arm: string, h: number, verdict: string) => ({ arm, h, verdict });
  const a = [cell("quality", 60, "passed"), cell("value", 60, "did not pass"), cell("quality", 120, "passed")];
  assert.deepEqual(besideVerdict(a, a).support, [{ arm: "quality", h: 60 }, { arm: "quality", h: 120 }]);
  assert.equal(besideVerdict(a, a).agree, true);
  const b = besideVerdict(a, [cell("quality", 60, "passed"), cell("value", 60, "passed"), cell("quality", 120, "did not pass")]);
  assert.deepEqual([b.agree, b.support], [false, [{ arm: "quality", h: 60 }]]);
  assert.match(b.mustSay, /depends on doubtful rows.*may not be used to change any BUY/);
});
