// The any-price figures reader's order and pace: Under $10 companies are left to their own reader, fresh Under $10
// reads are reused, and the reader yields while the Under $10 group has companies due. No network, no database.
//
//   node --experimental-strip-types --test src/lib/growth-any.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { ANY_PER_PASS, ANY_PER_PASS_YIELDING, anyOrder, isDue, passLimit } from "./growth-any.ts";

const NOW = Date.parse("2026-12-07T22:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86400_000).toISOString();

test("due: never read, a week old, or a failed read a day old", () => {
  assert.equal(isDue(undefined, NOW), true);
  assert.equal(isDue({ readAt: ago(3), status: "ok" }, NOW), false);
  assert.equal(isDue({ readAt: ago(8), status: "ok" }, NOW), true);
  assert.equal(isDue({ readAt: ago(0.5), status: "error" }, NOW), false);
  assert.equal(isDue({ readAt: ago(2), status: "error" }, NOW), true);
  assert.equal(isDue({ readAt: "junk", status: "ok" }, NOW), true);
});

test("order: the board's stocks first, then never read, then oldest; Under $10 group and fresh Under $10 reads left out", () => {
  const universe = ["BIG", "MID", "CHEAP", "SHARED", "OLD", "LISTED", "FRESH"];
  const own = new Map([["OLD", { readAt: ago(30), status: "ok" }], ["MID", { readAt: ago(10), status: "ok" }], ["FRESH", { readAt: ago(1), status: "ok" }]]);
  const shared = new Map([["SHARED", { readAt: ago(2), status: "ok" }]]);
  const order = anyOrder(universe, ["LISTED", "CHEAP", "NOTINUNIVERSE"], new Set(["CHEAP"]), own, shared, NOW);
  assert.deepEqual(order, ["LISTED", "BIG", "OLD", "MID"]);
});

test("a stale Under $10 read does not stop this reader", () => {
  const shared = new Map([["X", { readAt: ago(20), status: "ok" }]]);
  assert.deepEqual(anyOrder(["X"], [], new Set(), new Map(), shared, NOW), ["X"]);
});

test("the pass yields while the Under $10 group has companies due", () => {
  assert.equal(passLimit(0), ANY_PER_PASS);
  assert.equal(passLimit(12), ANY_PER_PASS_YIELDING);
  assert.ok(ANY_PER_PASS_YIELDING < ANY_PER_PASS);
});
