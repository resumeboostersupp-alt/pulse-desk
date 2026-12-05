import assert from "node:assert/strict";
import { test } from "node:test";
import { closeMinuteOf, hasClosed, isMarketOpen, isSession, lastClosedSession, lastSessionOfMonth, newYorkNow, nextSession, NYSE_HOLIDAYS, previousSession, sessionsBetween } from "./nyse-calendar.ts";
import { NYSE_HOLIDAYS as FROZEN } from "./exploder-forward.ts";

const at = (iso: string) => Date.parse(iso);

// The calendar now lives in nyse-calendar.ts (the two NYSE modules were merged); this file keeps its tests.
test("the rule-based holidays for 2026 to 2028 are the exploder forward test's frozen list", () => {
  const ruled = [...NYSE_HOLIDAYS].filter((d) => d >= "2026-01-01" && d <= "2028-12-31").sort();
  assert.deepEqual(ruled, [...FROZEN].sort());
});

test("weekends and holidays are not sessions", () => {
  assert.equal(isSession("2026-12-05"), false); // Saturday
  assert.equal(isSession("2026-12-25"), false); // Christmas
  assert.equal(isSession("2026-11-26"), false); // Thanksgiving
  assert.equal(isSession("2026-12-04"), true);
  assert.equal(nextSession("2026-12-24"), "2026-12-28");
  assert.equal(previousSession("2026-11-27"), "2026-11-25");
  assert.equal(sessionsBetween("2026-12-23", "2026-12-28"), 2); // 24th and 28th
  assert.equal(sessionsBetween("2026-12-28", "2026-12-23"), 0);
});

test("half days close at 1 pm New York time", () => {
  assert.equal(closeMinuteOf("2026-11-27"), 13 * 60);
  assert.equal(closeMinuteOf("2026-12-24"), 13 * 60);
  assert.equal(closeMinuteOf("2026-12-23"), 16 * 60);
  assert.equal(closeMinuteOf("2026-12-25"), null);
});

test("New York time follows daylight saving", () => {
  // Winter: 21:00 UTC is 16:00 in New York. Summer: 20:00 UTC is 16:00.
  assert.deepEqual(newYorkNow(at("2026-12-04T21:00:00Z")), { day: "2026-12-04", minute: 16 * 60 });
  assert.deepEqual(newYorkNow(at("2026-07-08T20:00:00Z")), { day: "2026-07-08", minute: 16 * 60 });
  // 02:00 UTC on the 5th is still the evening of the 4th in New York.
  assert.equal(newYorkNow(at("2026-12-05T02:00:00Z")).day, "2026-12-04");
});

test("the market is open only in the regular session", () => {
  assert.equal(isMarketOpen(at("2026-12-04T14:00:00Z")), false); // 9:00 ET, before the open
  assert.equal(isMarketOpen(at("2026-12-04T14:30:00Z")), true); // 9:30 ET
  assert.equal(isMarketOpen(at("2026-12-04T20:59:00Z")), true); // 15:59 ET
  assert.equal(isMarketOpen(at("2026-12-04T21:00:00Z")), false); // the close
  assert.equal(isMarketOpen(at("2026-07-08T13:30:00Z")), true); // 9:30 EDT
  assert.equal(isMarketOpen(at("2026-12-24T18:30:00Z")), false); // 13:30 ET on a half day
  assert.equal(isMarketOpen(at("2026-12-25T16:00:00Z")), false); // holiday
});

test("the last closed session waits for the close plus the settling time", () => {
  assert.equal(lastClosedSession(at("2026-12-04T21:10:00Z")), "2026-12-03"); // 16:10 ET
  assert.equal(lastClosedSession(at("2026-12-04T21:15:00Z")), "2026-12-04"); // 16:15 ET
  assert.equal(lastClosedSession(at("2026-07-08T20:20:00Z")), "2026-07-08"); // summer, 16:20 EDT
  assert.equal(lastClosedSession(at("2026-12-24T18:20:00Z")), "2026-12-24"); // half day, 13:20 ET
  assert.equal(lastClosedSession(at("2026-12-26T15:00:00Z")), "2026-12-24"); // the day after Christmas
  assert.equal(lastClosedSession(at("2026-12-07T12:00:00Z")), "2026-12-04"); // Monday morning
  assert.equal(hasClosed("2026-12-04", at("2026-12-04T21:20:00Z"), 20), true);
  assert.equal(hasClosed("2026-12-04", at("2026-12-04T21:19:00Z"), 20), false);
});

test("the last session of a month skips weekends and holidays", () => {
  assert.equal(lastSessionOfMonth("2027-05-10"), "2027-05-28"); // May 31 2027 is Memorial Day
  assert.equal(lastSessionOfMonth("2027-01-15"), "2027-01-29"); // Jan 30-31 2027 are a weekend
  assert.equal(lastSessionOfMonth("2026-12-01"), "2026-12-31");
});
