import { test } from "node:test";
import assert from "node:assert/strict";
import { breakEven, chancePct, closesText, money, orderFee, storedWhen, wrongTimes } from "./bet-format.ts";

const NOW = Date.parse("2026-12-02T13:00:00Z");

test("closing times read in minutes, hours, days or a date, with singulars right", () => {
  assert.equal(closesText(null, NOW), "No close date");
  assert.equal(closesText("not a date", NOW), "No close date");
  assert.equal(closesText("2026-12-02T12:00:00Z", NOW), "Past its closing time");
  assert.equal(closesText("2026-12-02T13:20:00Z", NOW), "Closes in 20 min");
  assert.equal(closesText("2026-12-02T13:00:20Z", NOW), "Closes in 1 min");
  assert.equal(closesText("2026-12-02T14:10:00Z", NOW), "Closes in 1 hour");
  assert.equal(closesText("2026-12-02T19:00:00Z", NOW), "Closes in 6 hours");
  // 23.5 hours and over is a day, never "24 hours" next to "1 days".
  assert.equal(closesText("2026-12-03T12:40:00Z", NOW), "Closes in 1 day");
  assert.equal(closesText("2026-12-09T23:59:00Z", NOW), "Closes in 7 days");
  // e2e2: 03:59 UTC on 04-19 is 11:59 PM New York on 04-18, the day the question names (was "Closes 2027-04-19").
  assert.equal(closesText("2027-04-19T03:59:00Z", NOW), "Closes 2027-04-18");
  assert.equal(closesText("2027-04-19T15:00:00Z", NOW), "Closes 2027-04-19");
});

test("a chance near the ends keeps a decimal and never reads as a flat 0% or 100%", () => {
  assert.equal(chancePct(null), "—");
  assert.equal(chancePct(0.0005), "under 0.1%");
  assert.equal(chancePct(0.0015), "0.1%");
  assert.equal(chancePct(0.0075), "0.8%");
  assert.equal(chancePct(0.04), "4%");
  assert.equal(chancePct(0.4685), "47%");
  assert.equal(chancePct(0.9444999999999999), "94%");
  assert.equal(chancePct(0.9835), "98%");
  assert.equal(chancePct(0.997), "99.7%");
  assert.equal(chancePct(0.999), "99.9%");
  assert.equal(chancePct(0.9995), "over 99.9%");
  // The opened question's table keeps a decimal below 10 and above 90.
  assert.equal(chancePct(0.034, true), "3.4%");
  assert.equal(chancePct(0.9475, true), (0.9475 * 100).toFixed(1) + "%");
  assert.equal(chancePct(0.4685, true), "47%");
});

test("money carries a thousands separator and two decimals", () => {
  assert.equal(money(2757.142857), "$2,757.14");
  assert.equal(money(5), "$5.00");
  assert.equal(money(-12.5), "$12.50");
});

test("a likely pick is never said to be wrong zero times", () => {
  assert.equal(wrongTimes(0.946), "about 5 times in 100");
  assert.equal(wrongTimes(0.99), "about 1 time in 100");
  assert.equal(wrongTimes(0.997), "about 3 times in 1,000");
  assert.equal(wrongTimes(0.9995), "about 1 time in 1,000");
  assert.equal(wrongTimes(0.99996), "less than once in 1,000");
});

test("fees: Kalshi rounds the order's fee up to the cent, Polymarket uses its listed rate unrounded", () => {
  // 100 contracts at 50¢: 0.07 × 100 × 0.25 = $1.75 exactly, no rounding up past it.
  assert.equal(orderFee("kalshi", 0.07, 0.5, 100), 1.75);
  // 10 contracts at 73¢: 0.07 × 10 × 0.73 × 0.27 = 0.13797 → $0.14.
  assert.equal(orderFee("kalshi", 0.07, 0.73, 10), 0.14);
  assert.ok(Math.abs(orderFee("polymarket", 0.05, 0.73, 136.986) - 0.05 * 136.986 * 0.73 * 0.27) < 1e-12);
  assert.equal(orderFee("polymarket", 0, 0.73, 100), 0);
  assert.equal(orderFee("kalshi", 0.07, 1, 100), 0);
});

test("break-even is the cost plus the fee, rounded up and never past 100", () => {
  assert.equal(breakEven(0.73, 0), 73);
  assert.equal(breakEven(0.73, 0.05 * 0.73 * 0.27), 74);
  assert.equal(breakEven(0.999, 0.01), 100);
});

test("a stored time says its day when it is not today, and its age once it is an hour old", () => {
  assert.equal(storedWhen(null, NOW), "the last refresh");
  assert.equal(storedWhen("2026-12-02 12:39", NOW), "12:39 UTC");
  assert.equal(storedWhen("2026-12-02 11:30", NOW), "11:30 UTC, 1 hour ago");
  assert.equal(storedWhen("2026-12-01 20:00", NOW), "2026-12-01 20:00 UTC, 17 hours ago");
  assert.equal(storedWhen("2026-11-28 13:00", NOW), "2026-11-28 13:00 UTC, 4 days ago");
});

test("moveBesideLive: the stored day move is dropped once the live price has left the stored one by a point", async () => {
  const { moveBesideLive } = await import("./bet-format.ts");
  assert.equal(moveBesideLive(0.53, 0.455, 0.275), null);
  assert.equal(moveBesideLive(0.675, 0.675, 0.03), 0.03);
  assert.equal(moveBesideLive(0.675, 0.68, 0.03), 0.03);
  assert.equal(moveBesideLive(0.40, 0.41, 0.02), null);
  assert.equal(moveBesideLive(0.5, null, 0.02), 0.02);
  assert.equal(moveBesideLive(0.5, 0.6, null), null);
});

test("betsread: the Politics question list never rounds an open question's leader to 100% (was 'Hakeem Jeffries 100%')", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../politics-groups.tsx", import.meta.url), "utf8");
  assert.ok(!/Math\.round\(p \* 100\)\}%/.test(src), "politics-groups rounds its own percent");
  assert.match(src, /chancePct\(/);
  assert.equal(chancePct(0.996), "99.6%");
  assert.equal(chancePct(0.9996), "over 99.9%");
});
