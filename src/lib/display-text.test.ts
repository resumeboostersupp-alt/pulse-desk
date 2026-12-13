// Text helpers for figures that were printed raw (dataaudit W10, W11, W12, W14; 2026-12-12).
//
//   node --experimental-strip-types --test src/lib/display-text.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { ageWords, closeText, dollarPrice, olderThan, signedDollars, summedRun, dayCloseAt } from "./display-text.ts";

test("a stored close is rounded for a sentence, never the raw float", () => {
  assert.equal(closeText(92.38999938964844), "92.39");
  assert.equal(closeText(4.0999999), "4.10");
  assert.equal(closeText(0.4321), "0.4321");
  assert.equal(closeText(1234.5), "1,234.50");
  assert.equal(closeText(null), "–");
});

test("a price is written out, not rounded to thousands", () => {
  assert.equal(dollarPrice(1465.3), "$1,465", "was $1K");
  assert.equal(dollarPrice(48_210.7), "$48,211", "was $48K");
  assert.equal(dollarPrice(77.2), "$77.20");
  assert.equal(dollarPrice(0.4321), "$0.4321");
  assert.equal(dollarPrice(undefined), "–");
});

test("a negative sum has its minus before the dollar sign", () => {
  assert.equal(signedDollars(-4.85e9), "−$4.85B");
  assert.equal(signedDollars(570.9e6), "$570.9M");
  assert.equal(signedDollars(-12_000), "−$12K");
  assert.equal(signedDollars(-0.2), "$0");
  assert.equal(signedDollars(NaN), "–");
});

test("a verdict past its fresh window is old, and its age is put in words", () => {
  const now = Date.parse("2026-12-12T20:00:00Z");
  assert.equal(olderThan("2026-12-09T13:22:00Z", 30, now), true);
  assert.equal(olderThan("2026-12-12T13:22:00Z", 30, now), false);
  assert.equal(olderThan(null, 30, now), true);
  assert.equal(ageWords("2026-12-09T13:22:00Z", now), "3 days");
  assert.equal(ageWords("2026-12-12T15:00:00Z", now), "5 hours");
  assert.equal(ageWords("2026-12-12T19:40:00Z", now), "20 minutes");
});

test("our same-day temperature says when it was worked out and that it is a forecast", async () => {
  const { forecastIssueNote } = await import("./display-text.ts");
  assert.equal(forecastIssueNote("2026-12-12T15:40:00Z", "2026-12-13", "2026-12-12"), "worked out Dec 12, 10:40 AM ET");
  assert.match(forecastIssueNote("2026-12-12T15:40:00Z", "2026-12-12", "2026-12-12"), /^worked out Dec 12, 10:40 AM ET; a forecast, not a reading: the day is under way/);
  assert.equal(forecastIssueNote(null, "2026-12-13", "2026-12-12"), "time not stored");
});

// dataaudit M19 (2026-12-12): "Worst run −125%" read as a loss beyond everything; it is a sum of trade returns.
test("a worst run past −100% says it is summed", () => {
  assert.equal(summedRun("−125%", -1.25), "−125% summed");
  assert.equal(summedRun("−40%", -0.4), "−40%");
  assert.equal(summedRun("–", null), "–");
});

// dataaudit M30 (2026-12-12): a stored close shown with no time beside a live price.
test("a stored daily close gets its closing time", () => {
  assert.equal(new Date(dayCloseAt("2026-12-11", "equity")!).toISOString(), "2026-12-11T21:00:00.000Z");
  assert.equal(new Date(dayCloseAt("2026-07-10", "equity")!).toISOString(), "2026-07-10T20:00:00.000Z");
  assert.equal(new Date(dayCloseAt("2026-12-11", "crypto")!).toISOString(), "2026-12-11T23:59:59.000Z");
  assert.equal(dayCloseAt("", "crypto"), null);
  assert.equal(dayCloseAt("Dec 11", "equity"), null);
});
