// Attention acceleration on day-by-day counts. No network.
//   node --experimental-strip-types --test src/lib/attention-accel.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { accelOf } from "./attention-accel.ts";

const days = (counts: number[], last = "2026-12-06") => counts.map((n24, i) => ({ day: new Date(Date.parse(`${last}T00:00:00Z`) - (counts.length - 1 - i) * 86400_000).toISOString().slice(0, 10), n24 }));

test("needs 10 earlier days in the last 30", () => {
  const a = accelOf(days([1, 2, 1, 2, 1]), "2026-12-07", 5);
  assert.equal(a.label, "–");
  assert.match(a.why!, /5 earlier days/);
  assert.equal(accelOf(days(Array(12).fill(2), "2026-10-01"), "2026-12-07", 5).label, "–");
});

test("accelerating, rising, usual and fading", () => {
  const flat = days([2, 3, 2, 3, 2, 3, 2, 3, 2, 3, 2, 3]);
  const up = accelOf(flat, "2026-12-07", 9);
  assert.equal(up.label, "accelerating");
  assert.ok(up.z! >= 2 && up.trend5! > 0);
  assert.ok(Math.abs(up.sd! - 0.522) < 0.001); // the sample sd; the z divides by max(sd, 1)
  assert.equal(accelOf(flat, "2026-12-07", 4).label, "rising");
  assert.equal(accelOf(flat, "2026-12-07", 2).label, "about usual");
  assert.equal(accelOf(days([8, 9, 8, 9, 8, 9, 8, 9, 8, 9, 8, 9]), "2026-12-07", 6).label, "fading");
  assert.equal(accelOf(flat, "2026-12-07", null).label, "–");
});

test("today's own day in the stored list is not part of its usual", () => {
  const withToday = [...days(Array(12).fill(2)), { day: "2026-12-07", n24: 40 }];
  assert.equal(accelOf(withToday, "2026-12-07", 2).label, "about usual");
});
