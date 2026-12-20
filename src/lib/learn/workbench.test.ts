// learn3 stage C item 1: the indicator workbench's point-in-time rules (src/lib/learn/workbench.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as B from "./workbench.ts";

// ten sessions, Monday to Friday twice; day numbers since 1970
const days = [20454, 20455, 20456, 20457, 20458, 20461, 20462, 20463, 20464, 20465];
const n = days.length;
const spy = [100, 100, 100, 100, 101, 101, 101, 101, 101, 101];
const s: B.Series = { at: Array.from({ length: n }, (_, i) => i), c: [10, 10, 10, 10, 12, 12, 12, 12, 12, 12] };

test("earnings reaction: an 8-K is known at its own session's close; a calendar date with no time only a session later", () => {
  const timed = B.earnGapStamps(s, spy, [{ m: 4, timed: true }], n);
  assert.equal(timed.length, 1);
  assert.equal(timed[0].k, 4);
  assert.ok(Math.abs(timed[0].v - (0.2 - 0.01)) < 1e-12);
  const cal = B.earnGapStamps(s, spy, [{ m: 4, timed: false }], n);
  assert.equal(cal[0].k, 5);
  // the calendar date and the 8-K of the same report are one event, the 8-K kept
  const both = B.earnGapStamps(s, spy, [{ m: 4, timed: false }, { m: 5, timed: true }], n);
  assert.equal(both.length, 1);
  assert.equal(both[0].m, 4);
  // a report whose window runs past the panel is not stamped
  assert.equal(B.earnGapStamps(s, spy, [{ m: n - 1, timed: false }], n).length, 0);
});

test("insider buying counts the purchase records public in the 30 calendar days up to each one", () => {
  const st = B.insiderStamps([1, 3, 8], [0, 1, 2, 20, 21, 22, 23, 24, 40, 41]);
  assert.deepEqual(st.map((x) => [x.m, x.k, x.v]), [[1, 1, 1], [3, 3, 2], [8, 8, 2]]);
});

test("short interest is public finraLag sessions after settlement and compared only with a report at most 45 days older", () => {
  const long = Array.from({ length: 40 }, (_, i) => 20000 + i * 3);
  const st = B.siStamps([[0, 2], [5, 3], [30, 1.5]], long, 40);
  assert.deepEqual(st.map((x) => [x.m, x.k]), [[5, 5 + B.WB.finraLag]]);
  assert.ok(Math.abs(st[0].v - 0.5) < 1e-12);
});

test("asOf never returns a value before it was public, nor one older than the fresh window", () => {
  const st: B.Stamp[] = [{ m: 2, k: 4, v: 1 }, { m: 6, k: 7, v: 2 }];
  assert.equal(B.asOf(st, 3, 10), null);
  assert.equal(B.asOf(st, 4, 10)?.v, 1);
  assert.equal(B.asOf(st, 6, 10)?.v, 1);
  assert.equal(B.asOf(st, 7, 10)?.v, 2);
  assert.equal(B.asOf(st, 30, 10), null);
});

test("coverage counts look-ahead and outliers; the quality check turns a feature off for each reason", () => {
  const all = [[{ m: 1, k: 1, v: 0.1 }, { m: 3, k: 2, v: 9 }], []];
  const c = B.coverage("earnGap", all, [2, 9], (q) => q === 0, n);
  assert.equal(c.series, 1);
  assert.equal(c.lookAhead, 1);
  assert.equal(c.outliers, 1);
  assert.equal(c.freshShare, 1);
  assert.equal(c.staleSessions, n - 1 - 2);
  const q = B.quality(c, null);
  assert.equal(q.ok, false);
  assert.ok(q.reasons.some((r) => /before they were public/.test(r)));
  assert.ok(B.quality({ feature: "x", stamps: 1000, freshShare: 0.1, outliers: 0, staleSessions: 0, lookAhead: 0 }, 0.5).reasons.some((r) => /under half/.test(r)));
  assert.equal(B.quality({ feature: "x", stamps: 1000, freshShare: 0.5, outliers: 3, staleSessions: 2, lookAhead: 0 }, 0.5).ok, true);
});
