// The Under $10 company-figures reader's pace and order. Pure; no database, no network.
//   node --experimental-strip-types --test src/lib/cheap-growth-pace.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { FIGURES_PASS_MS, FIGURES_PER_PASS, OLD_FIGURES_PASS_MS, OLD_FIGURES_PER_PASS, figuresOrder, finishEstimate, finishSentence, type FigIndex } from "./cheap-growth-pace.ts";

test("the pass is longer and its ceiling higher than before, never lower", () => {
  assert.ok(FIGURES_PASS_MS > OLD_FIGURES_PASS_MS);
  assert.ok(FIGURES_PER_PASS > OLD_FIGURES_PER_PASS);
});

test("order: price-flagged, then unread on a list, then other unread, then oldest read", () => {
  const index: FigIndex = new Map([
    ["OLD", { readAt: "2026-11-01T00:00:00Z", status: "ok", flows: true }],
    ["NEW", { readAt: "2026-12-01T00:00:00Z", status: "ok", flows: true }],
  ]);
  const members = ["NEW", "A", "B", "OLD", "LISTED", "FLAG"];
  const order = figuresOrder(members, ["FLAG", "NOTMEMBER"], ["LISTED", "OUTSIDE"], index);
  assert.deepEqual(order, ["FLAG", "LISTED", "A", "B", "OLD", "NEW"]);
});

test("order holds every member exactly once", () => {
  const members = ["X", "Y", "Z"];
  const order = figuresOrder(members, ["Y"], ["Z", "Y"], new Map());
  assert.equal(order.length, 3);
  assert.deepEqual(new Set(order), new Set(members));
});

test("finish estimate from the measured pace", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  // 60 in the last 6 hours, and one read before the window so the window is the full six hours.
  const reads = [...Array.from({ length: 60 }, (_, i) => new Date(now - i * 6 * 60_000).toISOString()), new Date(now - 7 * 3600_000).toISOString()];
  const e = finishEstimate(reads, 100, now, false);
  assert.equal(e.readInWindow, 60);
  assert.equal(e.perHour, 10);
  assert.equal(Date.parse(e.finishAt ?? ""), now + 10 * 3600_000);
  const s = finishSentence(e, now);
  assert.match(s, /about 10 hours/);
  assert.match(s, /not a promise/);
  assert.doesNotMatch(s, /NaN|undefined|Invalid Date/);
});

test("no finish time when nothing was read, when stopped, and a plain line when done", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  const none = finishEstimate(["2026-11-01T00:00:00Z"], 5, now, false);
  assert.equal(none.finishAt, null);
  assert.match(finishSentence(none, now), /no finish time/);
  const stopped = finishEstimate([new Date(now - 60_000).toISOString()], 5, now, true);
  assert.equal(stopped.finishAt, null);
  assert.match(finishSentence(stopped, now), /refused/);
  assert.match(finishSentence(finishEstimate([], 0, now, false), now), /Every company/);
  // Junk read times are ignored, never NaN.
  const junk = finishEstimate(["not a date", "", Number.NaN], 3, now, false);
  assert.equal(junk.perHour, null);
  assert.doesNotMatch(finishSentence(junk, now), /NaN|undefined/);
});

test("a reader that only just started is measured from its first read, never under a quarter hour", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  const e = finishEstimate([new Date(now - 60_000).toISOString(), new Date(now - 30_000).toISOString()], 10, now, false);
  assert.equal(e.windowHours, 0.3); // 0.25 rounded to one place
  assert.equal(e.perHour, 8);
});
