import test from "node:test";
import assert from "node:assert/strict";
import { asOfWords, chartSummary, cleanPoints, downsample, fitRanges, nearestIndex, niceTicks, spanWords, RANGES } from "./chart-kit.ts";

const DAY = 86_400_000;
const at = (iso: string) => Date.parse(`${iso}T12:00:00Z`);

// ---------------------------------------------------------------- cleanPoints

test("cleanPoints drops non-finite values, sorts by time and keeps the last value of a repeated time", () => {
  const out = cleanPoints([
    { t: 3, v: 30 },
    { t: 1, v: Number.NaN },
    { t: 2, v: 20 },
    { t: 3, v: 31 },
    { t: Number.POSITIVE_INFINITY, v: 1 },
    { t: 1, v: 10 },
    null as unknown as { t: number; v: number },
  ]);
  assert.deepEqual(out, [{ t: 1, v: 10 }, { t: 2, v: 20 }, { t: 3, v: 31 }]);
});

// ---------------------------------------------------------------- spanWords

test("spanWords says a span the way a reader counts it", () => {
  assert.equal(spanWords(1 * DAY), "1 day");
  assert.equal(spanWords(5 * DAY), "5 days");
  assert.equal(spanWords(30 * DAY), "30 days");
  assert.equal(spanWords(91 * DAY), "3 months");
  assert.equal(spanWords(182 * DAY), "6 months");
  assert.equal(spanWords(365 * DAY), "1 year");
  assert.equal(spanWords(5 * 365 * DAY), "5 years");
  assert.equal(spanWords(6.5 * 3_600_000), "7 hours");
  assert.equal(spanWords(40 * 60_000), "40 minutes");
});

// ---------------------------------------------------------------- chartSummary

test("chartSummary: a price series gives the move in percent, the span, and the low and high with their days", () => {
  const pts = [
    { t: at("2026-06-12"), v: 100 },
    { t: at("2026-08-03"), v: 90 },
    { t: at("2026-11-02"), v: 112 },
    { t: at("2026-12-11"), v: 104.2 },
  ];
  assert.equal(chartSummary(pts, { unit: "price" }), "Up 4.2% over 6 months; lowest 90.00 on Aug 3, highest 112.00 on Nov 2.");
});

test("chartSummary: a fall, and a low on the first day, names the first day", () => {
  const pts = [
    { t: at("2026-12-01"), v: 50 },
    { t: at("2026-12-05"), v: 60 },
    { t: at("2026-12-11"), v: 55 },
  ];
  assert.equal(chartSummary(pts, { unit: "price" }), "Up 10.0% over 10 days; lowest 50.00 on Dec 1, highest 60.00 on Dec 5.");
  const down = [
    { t: at("2026-12-01"), v: 60 },
    { t: at("2026-12-11"), v: 45 },
  ];
  assert.equal(chartSummary(down, { unit: "price" }), "Down 25.0% over 10 days; lowest 45.00 on Dec 11, highest 60.00 on Dec 1.");
});

test("chartSummary: the year is written when the low or high falls in another year than the last point", () => {
  const pts = [
    { t: at("2025-03-10"), v: 10 },
    { t: at("2026-03-10"), v: 12 },
  ];
  assert.equal(chartSummary(pts, { unit: "price" }), "Up 20.0% over 1 year; lowest 10.00 on Mar 10, 2025, highest 12.00 on Mar 10.");
});

test("chartSummary: a chance series (0 to 1) moves in points and reads as 'in 100'", () => {
  const pts = [
    { t: at("2026-11-11"), v: 0.23 },
    { t: at("2026-11-20"), v: 0.18 },
    { t: at("2026-12-11"), v: 0.29 },
  ];
  assert.equal(chartSummary(pts, { unit: "chance" }), "Up 6 points over 30 days, from 23 to 29 in 100; lowest 18 on Nov 20, highest 29 on Dec 11.");
});

test("chartSummary: a level that can be zero or negative moves in its own unit, never in percent", () => {
  const pts = [
    { t: at("2025-12-11"), v: -0.25 },
    { t: at("2026-06-11"), v: 0.1 },
    { t: at("2026-12-11"), v: 0.05 },
  ];
  assert.equal(chartSummary(pts, { unit: "level", digits: 2, suffix: " pts" }), "Up 0.30 pts over 1 year, from -0.25 pts to 0.05 pts; lowest -0.25 pts on Dec 11, 2025, highest 0.10 pts on Jun 11.");
});

test("chartSummary: flat, one point, and empty", () => {
  assert.equal(chartSummary([{ t: at("2026-12-01"), v: 5 }, { t: at("2026-12-11"), v: 5 }], { unit: "price" }), "Flat over 10 days at 5.00.");
  assert.equal(chartSummary([{ t: at("2026-12-01"), v: 5 }], { unit: "price" }), null);
  assert.equal(chartSummary([], { unit: "price" }), null);
});

test("chartSummary: a price that starts at zero has no percent move, so the move is said in its own unit", () => {
  const pts = [
    { t: at("2026-12-01"), v: 0 },
    { t: at("2026-12-11"), v: 2 },
  ];
  assert.equal(chartSummary(pts, { unit: "price" }), "Up 2.00 over 10 days, from 0.00 to 2.00; lowest 0.00 on Dec 1, highest 2.00 on Dec 11.");
});

test("chartSummary: an intraday series names times, not days, in the zone it is given", () => {
  const t0 = Date.parse("2026-12-11T14:30:00Z");
  const pts = [
    { t: t0, v: 100 },
    { t: t0 + 60 * 60_000, v: 98 },
    { t: t0 + 6.5 * 3_600_000, v: 101 },
  ];
  assert.equal(chartSummary(pts, { unit: "price", tz: "America/New_York" }), "Up 1.0% over 7 hours; lowest 98.00 at 10:30 AM, highest 101.00 at 4:00 PM.");
});

// ---------------------------------------------------------------- fitRanges

test("fitRanges offers only the spans the stored history can fill", () => {
  const last = at("2026-12-11");
  const year = [{ t: last - 366 * DAY, v: 1 }, { t: last, v: 2 }];
  assert.deepEqual(fitRanges(year, RANGES).map((r) => r.label), ["1D", "5D", "1M", "6M", "1Y"]);
  const month = [{ t: last - 31 * DAY, v: 1 }, { t: last, v: 2 }];
  assert.deepEqual(fitRanges(month, RANGES).map((r) => r.label), ["1D", "5D", "1M"]);
  // A stored series a few days short of a full span still offers it (weekends, a late first day): 10% slack.
  const nearly = [{ t: last - 340 * DAY, v: 1 }, { t: last, v: 2 }];
  assert.deepEqual(fitRanges(nearly, RANGES).map((r) => r.label), ["1D", "5D", "1M", "6M", "1Y"]);
  assert.deepEqual(fitRanges([], RANGES), []);
  assert.deepEqual(fitRanges([{ t: last, v: 1 }], RANGES), []);
});

// ---------------------------------------------------------------- asOfWords

test("asOfWords: a time, its age, and stale once past the series' own limit", () => {
  const now = Date.parse("2026-12-14T15:00:00Z");
  const fresh = asOfWords(Date.parse("2026-12-14T14:30:00Z"), now, 2 * 3_600_000);
  assert.equal(fresh.stale, false);
  assert.equal(fresh.text, "as of Dec 14, 9:30 AM ET (30 min ago)");
  const old = asOfWords(Date.parse("2026-12-11T21:00:00Z"), now, 26 * 3_600_000);
  assert.equal(old.stale, true);
  assert.equal(old.text, "as of Dec 11, 4:00 PM ET (2 days ago)");
  const none = asOfWords(null, now, 3_600_000);
  assert.equal(none.stale, true);
  assert.equal(none.text, "time of the read not stored");
});

// ---------------------------------------------------------------- niceTicks

test("niceTicks gives round steps that cover the range", () => {
  assert.deepEqual(niceTicks(182.1, 260.1, 4), [200, 220, 240, 260]);
  assert.deepEqual(niceTicks(0, 1, 5), [0, 0.2, 0.4, 0.6, 0.8, 1]);
  assert.deepEqual(niceTicks(-0.3, 0.12, 4), [-0.3, -0.2, -0.1, 0, 0.1]);
  assert.deepEqual(niceTicks(5, 5, 4), [5]);
  assert.deepEqual(niceTicks(Number.NaN, 5, 4), []);
});

// ---------------------------------------------------------------- nearestIndex

test("nearestIndex finds the point nearest a time, for the pointer read-out", () => {
  const pts = [{ t: 0, v: 1 }, { t: 10, v: 2 }, { t: 20, v: 3 }, { t: 40, v: 4 }];
  assert.equal(nearestIndex(pts, -5), 0);
  assert.equal(nearestIndex(pts, 4), 0);
  assert.equal(nearestIndex(pts, 6), 1);
  assert.equal(nearestIndex(pts, 29), 2);
  assert.equal(nearestIndex(pts, 31), 3);
  assert.equal(nearestIndex(pts, 99), 3);
  assert.equal(nearestIndex([], 5), -1);
});

// ---------------------------------------------------------------- downsample

test("downsample keeps the first, last, lowest and highest points and never more than asked", () => {
  const pts = Array.from({ length: 5000 }, (_, i) => ({ t: i, v: Math.sin(i / 50) * 10 + (i === 3333 ? 500 : 0) + (i === 1234 ? -400 : 0) }));
  const out = downsample(pts, 400);
  assert.ok(out.length <= 400, `got ${out.length}`);
  assert.equal(out[0].t, 0);
  assert.equal(out.at(-1)!.t, 4999);
  assert.ok(out.some((p) => p.t === 3333), "the spike stays");
  assert.ok(out.some((p) => p.t === 1234), "the dip stays");
  for (let i = 1; i < out.length; i++) assert.ok(out[i].t > out[i - 1].t);
  // short series come back unchanged
  assert.deepEqual(downsample(pts.slice(0, 10), 400), pts.slice(0, 10));
});

// ---------------------------------------------------------------- tickDigits

test("tickDigits: enough decimals that neighbouring ticks never read the same (EURUSD 1.0772-1.0790 read '1.08' seven times)", async () => {
  const { tickDigits } = await import("./chart-kit.ts");
  assert.equal(tickDigits(1.0772, 1.079, 5), 4);
  assert.equal(tickDigits(77.55, 77.7, 5), 3);
  assert.equal(tickDigits(182, 260, 4), 0);
  assert.equal(tickDigits(7040, 7110, 4), 0);
  assert.equal(tickDigits(0.000012, 0.000019, 4), 6);
  assert.equal(tickDigits(5, 5, 4), 2);
  // each tick, written with those decimals, is distinct
  for (const [lo, hi] of [[1.0772, 1.079], [77.55, 77.7], [0.2, 0.31], [47200, 47950]] as const) {
    const d = tickDigits(lo, hi, 5);
    const ts = niceTicks(lo, hi, 5).map((v) => v.toFixed(d));
    assert.equal(new Set(ts).size, ts.length, `${lo}-${hi}: ${ts.join(",")}`);
  }
});

// ---------------------------------------------------------------- axisMonth

test("axisMonth writes the year in full: 'Dec 26' read as the 26th of December on four charts", async () => {
  const { axisMonth } = await import("./chart-kit.ts");
  assert.equal(axisMonth(Date.parse("2026-12-15T12:00:00Z")), "Dec 2026");
  assert.equal(axisMonth(Date.parse("2022-08-01T00:30:00Z")), "Aug 2022");
  assert.equal(axisMonth(Number.NaN), "");
});

test("chartSummary: a rate in percent moves in percentage points, never 'up 0.25%'", () => {
  const pts = [
    { t: at("2025-12-11"), v: 4.31 },
    { t: at("2026-12-11"), v: 3.56 },
  ];
  assert.equal(chartSummary(pts, { unit: "level", suffix: "%", moveSuffix: " percentage points" }), "Down 0.75 percentage points over 1 year, from 4.31% to 3.56%; lowest 3.56% on Dec 11, highest 4.31% on Dec 11, 2025.");
});

test("chartSummary: a prefix and suffix dress every figure ($2,900B)", () => {
  const pts = [
    { t: at("2026-06-11"), v: 3000 },
    { t: at("2026-12-11"), v: 2850 },
  ];
  assert.equal(chartSummary(pts, { unit: "price", digits: 0, prefix: "$", suffix: "B" }), "Down 5.0% over 6 months; lowest $2,850B on Dec 11, highest $3,000B on Jun 11.");
});
