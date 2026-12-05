import assert from "node:assert/strict";
import { test } from "node:test";
import { buyWindow, gainSpan, lastFullMonth } from "./buy-window.ts";

const at = (iso: string) => new Date(`${iso}T15:00:00Z`);

test("the window is the calendar month after the ranking", () => {
  const w = buyWindow("2026-10", at("2026-11-10"))!;
  assert.equal(w.formed, "2026-10-31");
  assert.equal(w.closes, "2026-11-30");
  assert.equal(w.daysLeft, 20);
  assert.equal(w.state, "open");
});

test("its last day, the day after, and a ranking month still running", () => {
  assert.equal(buyWindow("2026-10", at("2026-11-30"))!.state, "last");
  assert.equal(buyWindow("2026-10", at("2026-12-01"))!.state, "stale");
  assert.equal(buyWindow("2026-10", at("2026-12-01"))!.daysLeft, 0);
  assert.equal(buyWindow("2026-11", at("2026-11-30"))!.state, "early");
});

test("year ends and February are handled, and junk is refused", () => {
  assert.equal(buyWindow("2026-12", at("2027-01-05"))!.closes, "2027-01-29"); // the 30th and 31st are a weekend
  assert.equal(buyWindow("2027-01", at("2027-02-05"))!.closes, "2027-02-26"); // the 27th and 28th are a weekend
  assert.equal(buyWindow("soon", at("2027-02-05")), null);
});

test("the gain's stretch is named by its real ends, across a year boundary too", () => {
  assert.equal(gainSpan("2026-10"), "End Oct 25 to end Sep 26");
  assert.equal(gainSpan("2027-01"), "End Jan 26 to end Dec 26");
  assert.equal(gainSpan("x"), null);
});

test("the latest finished month, including across a year end", () => {
  assert.equal(lastFullMonth(new Date("2026-11-30T23:59:00Z")), "2026-10");
  assert.equal(lastFullMonth(new Date("2026-12-01T00:01:00Z")), "2026-11");
  assert.equal(lastFullMonth(new Date("2027-01-03T12:00:00Z")), "2026-12");
});

test("a month that ends on a weekend or a holiday closes on its last session (audit L7)", () => {
  // January 2027 ends on a Sunday: the last day is Friday the 29th, not the 31st.
  const fri = buyWindow("2026-12", at("2027-01-29"))!;
  assert.equal(fri.closes, "2027-01-29");
  assert.equal(fri.state, "last");
  assert.equal(fri.daysLeft, 0);
  assert.equal(buyWindow("2026-12", at("2027-01-27"))!.daysLeft, 2);
  assert.equal(buyWindow("2026-12", at("2027-01-31"))!.state, "stale");
  // May 2027 ends on Memorial Day: the last session is Friday the 28th.
  assert.equal(buyWindow("2027-04", at("2027-05-10"))!.closes, "2027-05-28");
  // A US evening is still that day in New York, though it is the next day in UTC.
  assert.equal(buyWindow("2026-10", new Date("2026-11-30T23:30:00Z"))!.state, "last");
});
