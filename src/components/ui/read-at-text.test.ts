//   node --experimental-strip-types --test src/components/ui/read-at-text.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { agoText, cycleMs, readAtState } from "./read-at-text.ts";

const NOW = Date.parse("2026-12-05T15:00:00Z");

test("cycles in plain words", () => {
  assert.equal(cycleMs("5 min"), 300_000);
  assert.equal(cycleMs("1 hour"), 3600_000);
  assert.equal(cycleMs("1 day"), 86400_000);
  assert.equal(cycleMs("10 minutes"), 600_000);
  assert.equal(cycleMs("whenever"), null);
});

test("fresh and stale", () => {
  assert.deepEqual(readAtState(new Date(NOW - 3 * 60_000).toISOString(), "5 min", NOW)?.text, "read 3 min ago");
  const old = readAtState(NOW - 9 * 3600_000, "5 min", NOW);
  assert.equal(old?.text, "stale: last read 9 hours ago");
  assert.equal(old?.stale, true);
  // Exactly three cycles is not yet stale.
  assert.equal(readAtState(NOW - 15 * 60_000, "5 min", NOW)?.stale, false);
});

test("no usable time is null, never Invalid Date", () => {
  assert.equal(readAtState(null, "5 min", NOW), null);
  assert.equal(readAtState("garbage", "5 min", NOW), null);
  assert.equal(readAtState(Number.NaN, "5 min", NOW), null);
  const s = readAtState(NOW - 1000, "unknown", NOW);
  assert.equal(s?.text, "read just now");
  assert.doesNotMatch(s?.title ?? "", /Invalid|NaN|undefined/);
});

test("ago text", () => {
  assert.equal(agoText(10_000), "just now");
  assert.equal(agoText(3600_000), "1 hour ago");
  assert.equal(agoText(3 * 86400_000), "3 days ago");
});
