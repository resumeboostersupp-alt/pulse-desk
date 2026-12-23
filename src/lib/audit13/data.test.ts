// audit13 (round 2 of 5 of the owner's "Audit everything. Data formulas and edges and upgrade any weakenesses"): the
// data items. Pure or in-memory; no network. Dates are relative to the clock, so the suite runs the same 120 days on.
//   node --experimental-strip-types --test src/lib/audit13/data.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasImports } from "../test-pglite.ts";

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** The first weekday on or after a day. */
const weekday = (ms: number) => {
  let t = ms;
  while ([0, 6].includes(new Date(t).getUTCDay())) t += DAY;
  return isoDay(t);
};

test("item 3: a company that has just reported keeps its next date ~95 days ahead (the store held 92 days of a 3-month answer)", async () => {
  aliasImports();
  const { calendarFromAlphaVantage, calendarHits, applyCalendarHit, EARNINGS_STORE_DAYS } = await import("../catalysts.server.ts");
  const { emptyRecord } = await import("../catalysts.ts");
  const { nextEarningsOf, earningsLine } = await import("../next-earnings.ts");
  const now = Date.now();
  const today = isoDay(now);
  const next = weekday(now + 95 * DAY);
  const store = calendarFromAlphaVantage([{ symbol: "CCL", reportDate: next, fiscalDateEnding: null, estimate: 0.25, currency: "USD", timing: "b" }], today, new Date(now).toISOString());
  assert.ok(EARNINGS_STORE_DAYS >= 100);
  assert.ok(store.days[next], `the store keeps ${next}`);
  const hit = calendarHits(store, today).get("CCL");
  assert.equal(hit?.date, next);
  const rec = applyCalendarHit(emptyRecord("CCL"), hit!, now, today, "Alpha Vantage earnings calendar");
  const line = earningsLine(nextEarningsOf(rec, today), today, now).text;
  assert.match(line, /^Earnings \w{3} \w{3} \d+ before open, in 9\d days \(expected\)$/, line);
  // Past the store's days the row is still left out (a date beyond the kept window is not shown as known).
  const far = calendarFromAlphaVantage([{ symbol: "FAR", reportDate: weekday(now + 150 * DAY), fiscalDateEnding: null, estimate: null, currency: "USD", timing: "-" }], today, new Date(now).toISOString());
  assert.equal(calendarHits(far, today).get("FAR"), undefined);
});
