// node --experimental-strip-types --test src/lib/fresh1-live.test.ts
// fresh1 (2026-12-14): figures worked out from a price follow the live price through the SAME formula the stored
// figure uses. Each test checks the live path against the stored path at the stored price, then at a new price.
import test from "node:test";
import assert from "node:assert/strict";
import { liveYields, yieldOn } from "./dividends.ts";
import { fundLevel, roomToLevel } from "./portfolio-readings.ts";

test("dividend yields: the stored formula at the stored close, the live price when it is not a split away", () => {
  const row = { ttm: 4, fwd: 4.2, special: 0.5, p: 100, basisBreak: null };
  const stored = liveYields(row, null);
  assert.equal(stored.live, false);
  assert.equal(stored.yT, yieldOn(4, 100));
  assert.equal(stored.yT, 0.04);
  const live = liveYields(row, 80);
  assert.equal(live.live, true);
  assert.equal(live.yT, 0.05, "4 / 80");
  assert.equal(live.yF, 4.2 / 80);
  assert.equal(live.yR, 3.5 / 80, "regular yield leaves the specials out");
  // A live price half the stored close is a split the payments do not know yet: the stored close stays.
  const split = liveYields(row, 50);
  assert.equal(split.live, false);
  assert.equal(split.yT, 0.04);
  // A stored basis break blanks the yields, live or not.
  assert.equal(liveYields({ ...row, basisBreak: { readClose: 200, readDay: "2026-12-01" } }, 99).yT, null);
});

test("no amount or no price: no yield, never a division by zero", () => {
  assert.equal(yieldOn(0, 10), null);
  assert.equal(yieldOn(1, 0), null);
  assert.equal(yieldOn(null, 10), null);
});

test("room to a fund's level: one formula, at the live price or the close", () => {
  assert.equal(fundLevel({ exit: 98, line: 95 }), 98);
  assert.equal(fundLevel({ exit: null, line: 95 }), 95);
  assert.equal(roomToLevel(102, 100)?.toFixed(4), "0.0200");
  assert.equal(roomToLevel(99, 100)?.toFixed(4), "-0.0100");
  assert.equal(roomToLevel(null, 100), null);
  assert.equal(roomToLevel(100, 0), null);
});
