import assert from "node:assert/strict";
import { test } from "node:test";
import { metricsAt, SCREENS } from "./screens.ts";

/** Seventy quiet closes that wiggle a tenth of a percent a day. */
const quiet = () => Array.from({ length: 70 }, (_, i) => 100 * (1 + (i % 2 ? 0.001 : -0.001)));
const flagsOf = (closes: number[]) => {
  const m = metricsAt(closes, closes.length - 1)!;
  return SCREENS.filter((screen) => screen.flag(m)).map((screen) => screen.id);
};

test("too little history gives no reading", () => {
  assert.equal(metricsAt(quiet().slice(0, 60), 59), null);
});

test("a jump far beyond the usual move is a surge and a new high", () => {
  const closes = [...quiet(), 103];
  assert.deepEqual(flagsOf(closes), ["surge", "high"]);
});

test("a drop far beyond the usual move is a plunge and a new low", () => {
  const closes = [...quiet(), 97];
  assert.deepEqual(flagsOf(closes), ["plunge", "low"]);
});

test("an ordinary day raises no flag", () => {
  const closes = quiet();
  closes[closes.length - 1] = 100;
  assert.deepEqual(flagsOf(closes), []);
});

test("today's move is measured against the days before it, not including itself", () => {
  const closes = [...quiet(), 103];
  const m = metricsAt(closes, closes.length - 1)!;
  // The calm days move about 0.2% between closes, so a 3% day is many times the usual.
  assert.ok(m.z! > 10, String(m.z));
});
