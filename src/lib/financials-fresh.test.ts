import { test } from "node:test";
import assert from "node:assert/strict";
import { CHASE_DAYS, chaseDue, countStale, fqMonths, newerReported, noteReported, reportedOf, staleNote, type ReportedMap } from "./financials-fresh.ts";
import { anyOrder } from "./growth-any.ts";

test("the Build-A-Bear case: earnings reported 2026-12-03, figures for the quarter to 2026-08-01", () => {
  assert.equal(newerReported("2026-08-01", { date: "2026-12-03", fq: null }, "2026-12-06"), "2026-12-03");
  assert.equal(newerReported("2026-08-01", { date: "2026-12-03", fq: "Oct 2026" }, "2026-12-06"), "2026-12-03");
  assert.equal(staleNote("2026-12-03"), "Newer quarter reported 2026-12-03, not yet in our source");
});

test("the shown quarter's own report is not newer; a 52-53 week year a month off is the same quarter", () => {
  assert.equal(newerReported("2026-09-30", { date: "2026-11-05", fq: "Sep 2026" }, "2026-12-06"), null);
  assert.equal(newerReported("2026-08-01", { date: "2026-09-04", fq: "Jul 2026" }, "2026-12-06"), null, "quarter to Aug 1 is Nasdaq's July quarter");
  assert.equal(newerReported("2026-06-30", { date: "2026-08-05", fq: null }, "2026-12-06"), null, "36 days after the quarter: its own report");
  assert.equal(newerReported("2026-06-30", { date: "2026-11-05", fq: null }, "2026-12-06"), "2026-11-05");
  assert.equal(newerReported("2026-06-30", { date: "2026-12-10", fq: "Sep 2026" }, "2026-12-06"), null, "a future date is not reported yet");
  assert.equal(newerReported(null, { date: "2026-11-05", fq: null }, "2026-12-06"), null);
  assert.equal(newerReported("2026-06-30", null, "2026-12-06"), null);
});

test("fiscal quarter words", () => {
  assert.equal(fqMonths("Oct 2026"), 2026 * 12 + 9);
  assert.equal(fqMonths("Oct/2026"), 2026 * 12 + 9);
  assert.equal(fqMonths("October 2026"), 2026 * 12 + 9);
  assert.equal(fqMonths("Q3 2026"), null);
  assert.equal(fqMonths(null), null);
});

test("chase: daily re-read until the new quarter appears, for up to 30 days after the report", () => {
  const now = Date.parse("2026-12-06T15:00:00Z");
  const rep = { date: "2026-12-03", fq: null };
  assert.equal(chaseDue("2026-08-01", "2026-12-01T10:00:00Z", rep, now), true, "read before the report");
  assert.equal(chaseDue("2026-08-01", "2026-12-06T10:00:00Z", rep, now), false, "read after the report, under a day ago");
  assert.equal(chaseDue("2026-08-01", "2026-12-05T10:00:00Z", rep, now), true, "over a day ago");
  assert.equal(chaseDue("2026-10-31", "2026-12-01T10:00:00Z", rep, now), false, "the new quarter is in");
  assert.equal(chaseDue("2026-08-01", null, rep, now), true);
  // Noon UTC: the chase counts New York days (formulas1), and midnight UTC is still the evening before in New York.
  const late = Date.parse("2026-12-03T12:00:00Z") + (CHASE_DAYS + 1) * 86400_000;
  assert.equal(chaseDue("2026-08-01", "2026-12-04T10:00:00Z", rep, late), false, "past the chase window the weekly pace takes over");
});

test("the any-price reader puts a chased company first even when its weekly read is not due", () => {
  const now = Date.parse("2026-12-06T15:00:00Z");
  const own = new Map([["BBW", { readAt: "2026-12-04T00:00:00Z", status: "ok" }], ["AAA", { readAt: "2026-11-01T00:00:00Z", status: "ok" }]]);
  assert.deepEqual(anyOrder(["AAA", "BBW"], [], new Set(), own, new Map(), now), ["AAA"]);
  assert.deepEqual(anyOrder(["AAA", "BBW"], [], new Set(), own, new Map(), now, new Set(["BBW"])), ["BBW", "AAA"]);
  assert.deepEqual(anyOrder(["AAA", "BBW"], [], new Set(["BBW"]), own, new Map(), now, new Set(["BBW"])), ["AAA"], "the Under $10 reader owns its group");
});

test("the stored map: newest past report wins, future dates never enter, the count names the stale", () => {
  const map: ReportedMap = {};
  assert.equal(noteReported(map, "BBW", "2026-09-04", "Jul 2026", "2026-12-06"), true);
  assert.equal(noteReported(map, "BBW", "2026-12-03", null, "2026-12-06"), true);
  assert.equal(noteReported(map, "BBW", "2026-09-04", "Jul 2026", "2026-12-06"), false, "older report");
  assert.equal(noteReported(map, "BBW", "2026-12-03", "Oct 2026", "2026-12-06"), true, "same date, fills the quarter");
  assert.equal(noteReported(map, "NEW", "2026-12-20", null, "2026-12-06"), false);
  assert.deepEqual(reportedOf(map, "BBW"), { date: "2026-12-03", fq: "Oct 2026" });
  assert.equal(reportedOf(map, "NONE"), null);
  const c = countStale([{ symbol: "BBW", quarterEnd: "2026-08-01" }, { symbol: "OK", quarterEnd: "2026-09-30" }, { symbol: "NOREP", quarterEnd: "2026-03-31" }], { ...map, OK: ["2026-11-05", "Sep 2026"] }, "2026-12-06");
  assert.deepEqual(c, { stale: 1, checked: 2, symbols: ["BBW"], filingDue: 1 }, "BBW reported 2026-12-03: inside the 45-day filing lag (jobs1)");
});
