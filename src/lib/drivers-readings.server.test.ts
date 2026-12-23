// The Drivers readings forward record (2026-12-07-drivers-readings-forward): rows from drivers inputs, the key without
// a date, grading signed excess against the same-session average, and the 5-stock floor. No network, no database.
//
//   node --experimental-strip-types --test src/lib/drivers-readings.server.test.ts
import "../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { dueAt, gradeReadings, keyOf, MIN_FLAGGED, type ReadingsDay } from "./drivers-readings.server.ts";

test("a reading's key drops a trailing date so one reading is one key across sessions", () => {
  assert.equal(keyOf("cat:earnings:2026-12-09"), "cat:earnings");
  assert.equal(keyOf("fromHigh"), "fromHigh");
});

test("graded 20 sessions after the record day, at 21:00 UTC", () => {
  assert.match(dueAt("2026-12-08"), /^2027-01-0\dT21:00:00\.000Z$/);
});

test("grading: lean x (return - same-session mean), floor of five flagged stocks", () => {
  const days = Array.from({ length: 25 }, (_, i) => `d${String(i).padStart(2, "0")}`);
  const rows: ReadingsDay["rows"] = [];
  const closes = new Map<string, { days: string[]; closes: number[] }>();
  // Ten stocks: five flagged "a" +1 that gain 10% by h=5; five unflagged flat. One "b" -1 only (under the floor).
  for (let i = 0; i < 10; i++) {
    const s = `S${i}`;
    const up = i < 5;
    rows.push({ s, close: 100, leans: up ? [["a", 1]] : i === 9 ? [["b", -1]] : [] });
    closes.set(s, { days, closes: days.map((_, k) => (up && k >= 5 ? 110 : 100)) });
  }
  const g = gradeReadings({ registerId: "x", day: "d00", rows }, closes);
  assert.equal(g.n, 10);
  const a5 = g.keys.a.find((x) => x.h === 5)!;
  assert.equal(a5.flagged, 5);
  assert.ok(Math.abs(a5.d! - 0.05) < 1e-12, `mean 5% vs mean of all 10 = +5% excess, got ${a5.d}`);
  const b5 = g.keys.b.find((x) => x.h === 5)!;
  assert.equal(b5.flagged, 1);
  assert.equal(b5.d, null, `fewer than ${MIN_FLAGGED} flagged gives no figure`);
});

test("a stock without closes is left out, not counted as flat", () => {
  const rows: ReadingsDay["rows"] = [{ s: "X", close: 10, leans: [["a", 1]] }];
  const g = gradeReadings({ registerId: "x", day: "2026-12-08", rows }, new Map());
  assert.equal(g.n, 0);
  assert.equal(g.keys.a[0].flagged, 0);
});
