// jobs1: the collector's tail (tail.ts) and how the week's stats count a skipped step it ran (collector-stats.ts).
//
//   node --experimental-strip-types --test src/lib/jobs/tail.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { halfHourOf, readTail, skippedForTime, tailLead, tailWindowOpen } from "./tail.ts";
import { collectorStats } from "../collector-stats.ts";

const NAMES = ["scan", "nass quick stats", "market wide feeds", "bets", "macro vintages"];

test("the steps a run skipped for want of time: real step names only, in the run's order, once each", () => {
  const note = "via watch · scan stored 2488 (40 s) · nass quick stats skipped: out of time · bets: grading skipped: out of time · market wide feeds skipped: out of time (12 s left) · nass quick stats skipped: out of time";
  assert.deepEqual(skippedForTime(note, NAMES), ["nass quick stats", "market wide feeds"]);
  assert.deepEqual(skippedForTime(null, NAMES), []);
});

test("the tail's window and half hour", () => {
  assert.equal(tailWindowOpen(new Date("2026-12-20T14:12:59Z")), true);
  assert.equal(tailWindowOpen(new Date("2026-12-20T14:13:00Z")), false);
  assert.equal(tailWindowOpen(new Date("2026-12-20T14:41:00Z")), true);
  assert.equal(halfHourOf(Date.parse("2026-12-20T14:41:00Z")), "2026-12-20T14:30:00.000Z");
});

test("a tail note names its half hour and the steps it ran; a step it skipped again is not counted as run", () => {
  const lead = tailLead("2026-12-20T14:30:00.000Z", ["nass quick stats", "market wide feeds"]);
  assert.equal(lead, "via tail of 2026-12-20T14:30:00.000Z: ran nass quick stats, market wide feeds");
  assert.deepEqual(readTail(`${lead} · nass quick stats: 3 series (20 s) · market wide feeds skipped: out of time`), { slot: "2026-12-20T14:30:00.000Z", ran: ["nass quick stats"] });
  assert.equal(readTail("via watch · scan stored 2488"), null);
});

test("the week's stats: a skipped step the tail ran in the same half hour is caught up, not starved; standing refusals are not new failures", () => {
  const rows = [
    { ms: 180_000, ok: false, at: "2026-12-20T14:37:30Z", note: "via watch · growth any stopped: api.nasdaq.com refused the Under $10 reader (403) on 2026-12-08 · nass quick stats skipped: out of time · market wide feeds skipped: out of time" },
    { ms: 40_000, ok: true, at: "2026-12-20T14:44:10Z", note: `${tailLead("2026-12-20T14:30:00.000Z", ["nass quick stats", "market wide feeds"])} · nass quick stats: 3 series (20 s) · market wide feeds skipped: out of time` },
    { ms: 180_000, ok: false, at: "2026-12-20T15:07:30Z", note: "via watch · props-book failed: Bovada 404 · macro vintages skipped: out of time" },
  ];
  const s = collectorStats(rows);
  assert.equal(s.runs, 2, "tail runs are not collector runs");
  assert.equal(s.tails, 1);
  assert.equal(s.caughtUp, 1);
  assert.equal(s.starved, 2, "14:30 still left market wide feeds; 15:00 had no tail");
  assert.deepEqual(s.skipped, [{ step: "market wide feeds", times: 1 }, { step: "macro vintages", times: 1 }]);
  assert.equal(s.failed, 2);
  assert.equal(s.failedNew, 1, "only the Bovada failure is new");
});
