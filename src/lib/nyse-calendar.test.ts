//   node --experimental-strip-types --test src/lib/nyse-calendar.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { closeMinuteOf, isHalfDay, isSession, lastClosedSession, NYSE_HALF_DAYS, nyseHalfDays, nyseHolidays, previousSession, SPECIAL_CLOSURES, traded, tradedAfter, tradedBefore, weekdaysBetween } from "./nyse-calendar.ts";

test("the exchange's published 2026 and 2027 holidays", () => {
  assert.deepEqual([...nyseHolidays(2026)].sort(), ["2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25"]);
  assert.deepEqual([...nyseHolidays(2027)].sort(), ["2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24"]);
  // New Year's Day 2022 fell on a Saturday: no Friday closure the day before.
  assert.ok(!nyseHolidays(2022).has("2021-12-31") && !nyseHolidays(2022).has("2022-01-01"));
});

test("M3: weekday holidays are not sessions; the session before them is", () => {
  assert.equal(isSession("2026-12-25"), false);
  assert.equal(isSession("2027-01-01"), false);
  assert.equal(isSession("2026-12-24"), true);
  assert.equal(isSession("2026-12-05"), false, "a Saturday");
  assert.equal(previousSession("2026-12-28"), "2026-12-24");
  assert.equal(previousSession("2026-11-27"), "2026-11-25");
});

test("the last closed session, against the New York close plus 15 minutes", () => {
  assert.equal(lastClosedSession(Date.parse("2026-12-05T13:40:00Z")), "2026-12-04", "Saturday: Friday's");
  assert.equal(lastClosedSession(Date.parse("2026-12-07T13:40:00Z")), "2026-12-04", "Monday before the close: Friday's");
  assert.equal(lastClosedSession(Date.parse("2026-12-07T21:05:00Z")), "2026-12-04", "16:05 New York: not settled yet");
  assert.equal(lastClosedSession(Date.parse("2026-12-07T21:15:00Z")), "2026-12-07");
  // Summer: the close is 20:00 UTC, so 20:30 UTC is past it (the old 21:00 UTC rule waited an extra hour).
  assert.equal(lastClosedSession(Date.parse("2026-07-08T20:30:00Z")), "2026-07-08");
  assert.equal(lastClosedSession(Date.parse("2026-12-28T13:40:00Z")), "2026-12-24");
});

test("weekdays between two times", () => {
  assert.equal(weekdaysBetween(Date.parse("2026-12-02T11:15:00Z"), Date.parse("2026-12-05T13:40:00Z")), 2);
  assert.equal(weekdaysBetween(Date.parse("2026-12-02T11:15:00Z"), Date.parse("2026-12-08T13:40:00Z")), 4);
  assert.equal(weekdaysBetween(5, 1), 0);
  assert.equal(weekdaysBetween(NaN, 1), 0);
});

test("early closes follow the rule: the day after Thanksgiving, Christmas Eve on a weekday, July 3 before a weekday Fourth", () => {
  assert.deepEqual([...nyseHalfDays(2026)].sort(), ["2026-11-27", "2026-12-24"], "July 3 2026 is the observed Fourth, a full holiday");
  assert.deepEqual([...nyseHalfDays(2027)].sort(), ["2027-11-26"], "July 3 2027 is a Saturday; Christmas Eve 2027 is the observed Christmas");
  assert.deepEqual([...nyseHalfDays(2028)].sort(), ["2028-07-03", "2028-11-24"], "Christmas Eve 2028 is a Sunday");
  assert.deepEqual([...nyseHalfDays(2025)].sort(), ["2025-07-03", "2025-11-28", "2025-12-24"]);
  assert.deepEqual([...nyseHalfDays(2029)].sort(), ["2029-07-03", "2029-11-23", "2029-12-24"]);
  // The hand-typed 2026-2028 list the two old modules used.
  assert.deepEqual([...NYSE_HALF_DAYS].filter((d) => d >= "2026" && d < "2029").sort(), ["2026-11-27", "2026-12-24", "2027-11-26", "2028-07-03", "2028-11-24"]);
  assert.equal(isHalfDay("2026-12-24"), true);
  assert.equal(isHalfDay("2026-12-23"), false);
  assert.equal(closeMinuteOf("2029-07-03"), 13 * 60);
  assert.equal(closeMinuteOf("2029-07-04"), null);
  assert.equal(lastClosedSession(Date.parse("2029-07-03T17:20:00Z")), "2029-07-03", "13:20 EDT on a half day");
});

test("holidays past 2028 come from the rules", () => {
  assert.equal(isSession("2029-11-22"), false, "Thanksgiving 2029");
  assert.equal(isSession("2030-04-19"), false, "Good Friday 2030");
  assert.equal(isSession("2033-12-26"), false, "Christmas 2033 is a Sunday, kept on Monday");
});

test("audit35: a day of mourning is no trading day, and the yearly rules still count it for the tests registered on them", () => {
  assert.deepEqual([traded("2025-01-09"), tradedBefore("2025-01-10"), tradedAfter("2025-01-08")], [false, "2025-01-08", "2025-01-10"]);
  assert.deepEqual([tradedBefore("2012-10-31"), tradedAfter("2012-10-26")], ["2012-10-26", "2012-10-31"], "two days of storm, with a weekend beside them");
  assert.deepEqual([isSession("2025-01-09"), previousSession("2025-01-10")], [true, "2025-01-09"]);
  assert.deepEqual([tradedBefore("2026-12-28"), tradedAfter("2026-12-24"), traded("2026-12-25")], ["2026-12-24", "2026-12-28", false]);
  for (const d of SPECIAL_CLOSURES) assert.ok(isSession(d), `${d}: the yearly rules already hold it`);
});
