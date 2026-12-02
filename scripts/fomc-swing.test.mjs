// node --test scripts/fomc-swing.test.mjs — pure arithmetic of scripts/backtest-fomc-swing.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bumpFrom, weekGain, shiftedKeys, weekKeysOf, inHalf, firstMondayOnOrAfter, HALVES,
  parseHistoricalPage, parseCalendarPage, entryKind, weekRecords, yearEndsOf, decide,
} from "./backtest-fomc-swing.mjs";

test("historical headings: last day of the meeting, kinds, month-spanning meetings", () => {
  const html = [
    "<h5>February 3-4 Meeting - 1994</h5>",
    "<h5>February 28 Conference Call - 1994</h5>",
    "<h5 class=\"x\">April 30-May 1 Meeting - 1994</h5>",
    "<h5>March 15 (unscheduled) Meeting - 1994</h5>",
    "<h5>March 17-18 (cancelled) Meeting - 1994</h5>",
    "<h5>Jan/Feb 31-1 Meeting - 1994</h5>",
    "<h5>Not a meeting heading</h5>",
  ].join("\n");
  const { entries, unparsed } = parseHistoricalPage(html, 1994);
  assert.deepEqual(entries.map((e) => [e.date, e.kind]), [
    ["1994-02-04", "scheduled"], ["1994-02-28", "unscheduled"], ["1994-05-01", "scheduled"], ["1994-03-15", "unscheduled"], ["1994-03-18", "cancelled"], ["1994-02-01", "scheduled"],
  ]);
  assert.equal(unparsed.length, 0);
});

test("current calendar cells: Apr/May 30-1, SEP star, notation vote", () => {
  const cell = (m, d) => `<div class="fomc-meeting__month a"><strong>${m}</strong></div><div class="fomc-meeting__date b">${d}</div>`;
  const html = `<h4>2024 FOMC Meetings</h4>${cell("January", "30-31")}${cell("Apr/May", "30-1")}${cell("June", "11-12*")}<h4>2025 FOMC Meetings</h4>${cell("August", "22 (notation vote)")}`;
  const { entries } = parseCalendarPage(html);
  assert.deepEqual(entries.map((e) => [e.date, e.kind]), [["2024-01-31", "scheduled"], ["2024-05-01", "scheduled"], ["2024-06-12", "scheduled"], ["2025-08-22", "unscheduled"]]);
  assert.equal(entryKind("(unscheduled) Meeting"), "unscheduled");
});

test("week keys, the 3-week placebo shift and halves", () => {
  const k = weekKeysOf(["2024-01-31", "2024-02-01"]); // same ISO week
  assert.deepEqual([...k], ["2024-01-29"]);
  assert.deepEqual([...shiftedKeys(k, 3)], ["2024-02-19"]);
  assert.equal(firstMondayOnOrAfter("1997-01-01"), "1997-01-06");
  assert.equal(inHalf("2011-12-19", HALVES[0]), true);
  assert.equal(inHalf("2011-12-26", HALVES[0]), false); // ends 2012-01-01
  assert.equal(inHalf("2011-12-26", HALVES[1]), false);
  assert.equal(inHalf("2026-11-23", HALVES[1]), true);
  assert.equal(inHalf("2026-11-30", HALVES[1]), false);
});

test("b = mean ln(RV/HAR) on flagged weeks minus unflagged; needs 16 flagged", () => {
  const rows = [];
  for (let i = 0; i < 16; i++) rows.push({ RV: Math.E, H: 1, D: true }); // ln = 1
  for (let i = 0; i < 10; i++) rows.push({ RV: 1, H: Math.E, D: false }); // ln = -1
  assert.ok(Math.abs(bumpFrom(rows).b - 2) < 1e-12);
  assert.equal(bumpFrom(rows.slice(1)).b, null);
});

test("QLIKE gain: zero in unflagged weeks, positive when the bump moves F toward RV", () => {
  assert.equal(weekGain(2, 1, 0.5, false), 0);
  assert.ok(weekGain(2, 1, Math.log(2), true) > 0); // F = RV exactly
  assert.ok(weekGain(1, 1, 0.5, true) < 0); // bump where none was needed
  // QLIKE(RV, F) = RV/F - ln(RV/F) - 1; at RV=2, H=1: 2 - ln2 - 1; at F=2: 0
  assert.ok(Math.abs(weekGain(2, 1, Math.log(2), true) - (1 - Math.log(2))) < 1e-12);
});

test("week records: origin = last row of the previous ISO week, n and RV", () => {
  const dates = ["2024-01-04", "2024-01-05", "2024-01-08", "2024-01-09", "2024-01-10"];
  const ret = Float64Array.from([0.01, -0.02, 0.03, 0.01, -0.01]);
  const { recs } = weekRecords(ret, dates);
  assert.equal(recs.length, 1);
  assert.equal(recs[0].key, "2024-01-08");
  assert.equal(recs[0].t, 1);
  assert.equal(recs[0].n, 3);
  assert.ok(Math.abs(recs[0].RV - (0.0009 + 0.0001 + 0.0001)) < 1e-15);
  assert.deepEqual(yearEndsOf(["1995-12-29", "1996-01-02"]), [{ Y: 1996, L: 0 }, { Y: 1997, L: 1 }]);
});

test("deciding SE is the larger of Newey-West and the bootstrap", () => {
  const x = Array.from({ length: 300 }, (_, i) => Math.sin(i) * 0.1 + 0.01);
  const d = decide(x, 1);
  assert.equal(d.se, Math.max(d.seNeweyWest, d.seBootstrap));
  assert.ok(Math.abs(d.t - d.mean / d.se) < 1e-12);
});
