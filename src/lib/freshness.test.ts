// node --experimental-strip-types --test src/lib/freshness.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { freshLevel, repaintMs, worseLevel } from "./freshness.ts";

const MIN = 60_000;

test("the thresholds: fresh up to one cadence, amber up to three, red past three", () => {
  assert.equal(freshLevel(0, 10 * MIN), "fresh");
  assert.equal(freshLevel(10 * MIN, 10 * MIN), "fresh", "exactly one cadence is fresh");
  assert.equal(freshLevel(10 * MIN + 1, 10 * MIN), "amber");
  assert.equal(freshLevel(30 * MIN, 10 * MIN), "amber", "exactly three cadences is amber");
  assert.equal(freshLevel(30 * MIN + 1, 10 * MIN), "red");
});

test("no cadence, or no age: never judged", () => {
  assert.equal(freshLevel(99 * 86400_000, null), "fresh");
  assert.equal(freshLevel(99 * 86400_000, 0), "fresh");
  assert.equal(freshLevel(Number.NaN, 10 * MIN), "fresh");
});

test("worse level and repaint", () => {
  assert.equal(worseLevel("fresh", "amber"), "amber");
  assert.equal(worseLevel("red", "amber"), "red");
  assert.equal(repaintMs(5 * MIN), 15_000, "the minute count moves: repaint often");
  assert.equal(repaintMs(5 * 3600_000), 60_000);
});

test("intraday cadence: bar length plus the server's keep while open; none while shut", async () => {
  const { intradayCadenceMs } = await import("./freshness.ts");
  assert.equal(intradayCadenceMs("15min", true), 25 * 60_000);
  assert.equal(intradayCadenceMs("1min", true), 11 * 60_000);
  assert.equal(intradayCadenceMs("15min", false), null);
});
