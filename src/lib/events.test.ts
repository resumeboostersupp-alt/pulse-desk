import assert from "node:assert/strict";
import { test } from "node:test";
import { bandOf, brier, bucketChance, fairHomeChance, moneylineChance, phi, strikeHolds } from "./events.ts";

test("a bucket settles on the whole-degree reading", () => {
  assert.equal(strikeHolds({ type: "greater", floor: 55, cap: null }, 56), true);
  assert.equal(strikeHolds({ type: "greater", floor: 55, cap: null }, 55), false);
  assert.equal(strikeHolds({ type: "less", floor: null, cap: 44 }, 43), true);
  assert.equal(strikeHolds({ type: "between", floor: 46, cap: 47 }, 47), true);
  assert.equal(strikeHolds({ type: "between", floor: 46, cap: 47 }, 48), false);
  assert.equal(strikeHolds({ type: "odd", floor: 1, cap: 2 }, 1), null);
});

test("the normal curve is symmetric and bounded", () => {
  assert.ok(Math.abs(phi(0) - 0.5) < 1e-6);
  assert.ok(Math.abs(phi(1.96) - 0.975) < 1e-3);
  assert.ok(Math.abs(phi(-1) + phi(1) - 1) < 1e-6);
});

test("the chances of a full set of buckets add up to one", () => {
  const members = [44.2, 45.8, 46.1, 47.3, 46.6, 48.9, 45.1];
  const buckets = [
    { type: "less", floor: null, cap: 44 },
    { type: "between", floor: 44, cap: 45 },
    { type: "between", floor: 46, cap: 47 },
    { type: "between", floor: 48, cap: 49 },
    { type: "greater", floor: 49, cap: null },
  ];
  const total = buckets.reduce((sum, b) => sum + bucketChance(b, members, 1.5)!, 0);
  assert.ok(Math.abs(total - 1) < 1e-6, String(total));
  // Most members sit at 46 to 47, so that bucket must be the favorite.
  const chances = buckets.map((b) => bucketChance(b, members, 1.5)!);
  assert.equal(chances.indexOf(Math.max(...chances)), 2);
});

test("no forecast means no odds", () => {
  assert.equal(bucketChance({ type: "between", floor: 1, cap: 2 }, [], 1.5), null);
  assert.equal(bucketChance({ type: "odd", floor: 1, cap: 2 }, [1], 1.5), null);
});

test("a moneyline becomes a chance, and the two sides lose the bookmaker's margin", () => {
  assert.ok(Math.abs(moneylineChance("+150")! - 0.4) < 1e-9);
  assert.ok(Math.abs(moneylineChance("-180")! - 180 / 280) < 1e-9);
  assert.equal(moneylineChance("EVEN"), null);
  const home = fairHomeChance("-180", "+150")!;
  assert.ok(home > 0.6 && home < 180 / 280, String(home));
  assert.ok(Math.abs(home + fairHomeChance("+150", "-180")! - 1) < 1e-9);
});

test("the miss score and the price bands behave at the edges", () => {
  assert.equal(brier(1, true), 0);
  assert.equal(brier(0.5, false), 0.25);
  assert.equal(bandOf(0), 0);
  assert.equal(bandOf(0.1), 1);
  assert.equal(bandOf(1), 5);
});
