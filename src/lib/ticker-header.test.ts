// The ticker header's arithmetic and words: the readings the test scored, the buckets, the lead that must not imply a
// call the test does not support, the YTD span and the share link.
//
//   node --experimental-strip-types --test src/lib/ticker-header.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { BUCKET_RULES, bucketLine, bucketsOf, dayRangePos, headerFigures, headerLead, shareUrl, volVsAvg, volumeSoFar, yearRangePos, ytdBars, type HeaderResults } from "./ticker-header.ts";
import { tickerHeaderResults } from "./ticker-header-results.ts";
import { seriesMetaOf } from "./series-meta.ts";

const DAY = 86400_000;
const t0 = Date.UTC(2025, 0, 2);
const bars = (n: number, f: (i: number) => { c: number; h?: number; l?: number; v?: number }) => Array.from({ length: n }, (_, i) => ({ t: t0 + i * DAY, ...f(i) }));

test("day range position: 0 at the low, 1 at the high, null with no range", () => {
  assert.equal(dayRangePos(10, 12, 10), 0);
  assert.equal(dayRangePos(12, 12, 10), 1);
  assert.equal(dayRangePos(11, 12, 10), 0.5);
  assert.equal(dayRangePos(11, 11, 11), null);
  assert.equal(dayRangePos(11, null, 10), null);
});

test("volume against the 30 before it, and null without 30", () => {
  const v = [...Array(30).fill(100), 250];
  assert.equal(volVsAvg(v, 30), 2.5);
  assert.equal(volVsAvg(v, 29), null);
  assert.equal(volVsAvg([...Array(30).fill(0), 5], 30), null);
});

test("52-week position uses highs and lows and lets a live price set a new edge", () => {
  const highs = Array.from({ length: 252 }, (_, i) => 100 + (i % 10));
  const lows = highs.map((h) => h - 20);
  const r = yearRangePos(95, highs, lows, 251);
  assert.ok(r);
  assert.equal(r!.high, 109);
  assert.equal(r!.low, 80);
  assert.equal(yearRangePos(120, highs, lows, 251)!.pos, 1);
  assert.equal(yearRangePos(95, highs, lows, 100), null);
});

test("buckets follow the registered edges exactly", () => {
  assert.equal(BUCKET_RULES.dayChange.top, 0.05);
  assert.deepEqual(bucketsOf({ dayRange: 0.8, volume: 2, dayChange: 0.05, yearRange: 0.8, ytdRank: 0.8 }), ["dayRange-top", "volume-top", "dayChange-top", "yearRange-top", "ytd-top"]);
  assert.deepEqual(bucketsOf({ dayRange: 0.2, volume: 0.5, dayChange: -0.05, yearRange: 0.2, ytdRank: 0.19 }), ["dayRange-bottom", "volume-bottom", "dayChange-bottom", "yearRange-bottom", "ytd-bottom"]);
  assert.deepEqual(bucketsOf({ dayRange: 0.5, volume: 1, dayChange: 0, yearRange: 0.5, ytdRank: null }), []);
});

test("header figures from bars, moved by a live price", () => {
  const b = bars(300, (i) => ({ c: 100 + i * 0.1, h: 101 + i * 0.1, l: 99 + i * 0.1, v: i === 299 ? 3000 : 1000 }));
  const f = headerFigures(b, null);
  assert.equal(f.day, new Date(b[299].t).toISOString().slice(0, 10));
  assert.ok(Math.abs((f.dayChange as number) - (b[299].c / b[298].c - 1)) < 1e-12);
  assert.equal(f.volVsAvg, 3);
  assert.equal(f.avgVolume30, 1000);
  assert.equal(f.yearBars, 252);
  const live = headerFigures(b, 200);
  assert.equal(live.price, 200);
  assert.equal(live.dayHigh, 200, "a live price above the day's high is the new high");
  assert.equal(live.dayRange, 1);
  assert.equal(live.yearRange, 1);
  const none = headerFigures([], 5);
  assert.equal(none.price, 5);
  assert.equal(none.dayChange, null);
});

test("year-to-date counts from the last close of the previous year", () => {
  const b = [
    { t: Date.UTC(2025, 11, 30), c: 90 },
    { t: Date.UTC(2025, 11, 31), c: 100 },
    { t: Date.UTC(2026, 0, 2), c: 105 },
    { t: Date.UTC(2026, 0, 5), c: 110 },
  ];
  assert.ok(Math.abs((headerFigures(b).ytd as number) - 0.1) < 1e-12);
  // The YTD span starts at that same last close of the year before (dataaudit2 W5), so the chart window and the header agree.
  assert.equal(ytdBars(b), 3);
  assert.equal(ytdBars([]), 0);
  const w = [
    { t: Date.UTC(2025, 11, 30), c: 100 },
    { t: Date.UTC(2025, 11, 31), c: 110 },
    { t: Date.UTC(2026, 0, 2), c: 90 },
    { t: Date.UTC(2026, 0, 5), c: 95 },
    { t: Date.UTC(2026, 0, 6), c: 99 },
  ];
  const k = ytdBars(w);
  const win = w.slice(-k);
  assert.ok(Math.abs(win[win.length - 1].c / win[0].c - 1 - (headerFigures(w).ytd as number)) < 1e-12, "chart window −10.0% like the header, not +10.0%");
  // A history that starts this year has no earlier close: the window is this year's bars.
  assert.equal(ytdBars(w.slice(2)), 3);
});

test("the lead never implies a call when nothing passed, and says so first", () => {
  const scored: HeaderResults = { registerId: "x", status: "scored", verdict: "did not pass", headline: "", coverage: { from: "2022-01-03", to: "2026-10-29", stocks: 10, stockDates: 1000, sampleDates: 10 }, rows: [{ bucket: "dayChange-top", h: 20, n: 5000, months: 47, meanExcess: 0.005, t: 0.8, early: 0.01, late: 0, upShare: 0.47, allUpShare: 0.515, verdict: "NO EDGE" }] };
  const lead = headerLead(scored, ["dayChange-top"]);
  assert.equal(lead.trust, "no edge");
  assert.match(lead.answer, /^Up or down\? These readings cannot tell you/);
  assert.doesNotMatch(lead.answer + lead.lines.join(" "), /lean up|points up|will rise|buy/i);
  assert.match(lead.lines[0], /47 times in 100; any stock on the same days: 52 in 100/);
  assert.equal(headerLead(scored, []).trust, "no edge");
  assert.equal(headerLead(null, ["dayChange-top"]).trust, "untested");
  const passed = { ...scored, rows: [{ ...scored.rows[0], verdict: "PASSED" as const, meanExcess: -0.02 }] };
  const p = headerLead(passed, ["dayChange-top"]);
  assert.equal(p.trust, "passed");
  assert.match(p.answer, /lean down/);
  assert.equal(bucketLine(undefined), null);
});

test("the stored results agree with the ledger's words and the lead reads them", () => {
  assert.equal(tickerHeaderResults.registerId, "2026-12-07-ticker-header-readings-history");
  assert.equal(tickerHeaderResults.rows.length, 20);
  for (const r of tickerHeaderResults.rows) assert.ok(["PASSED", "NO EDGE", "TOO FEW TO TELL"].includes(r.verdict));
  const anyPassed = tickerHeaderResults.rows.some((r) => r.verdict === "PASSED");
  assert.equal(tickerHeaderResults.verdict === "did not pass", !anyPassed);
  if (!anyPassed) assert.equal(headerLead(tickerHeaderResults, ["yearRange-top", "volume-top"]).trust, "no edge");
});

test("share link carries the market in the query the page reads", () => {
  assert.equal(shareUrl("https://x.test/?tab=live#a", { id: "AAPL", kind: "equity", symbol: "AAPL", name: "Apple" }), "https://x.test/?tab=markets&s=AAPL&k=equity&n=Apple");
  assert.equal(shareUrl("https://x.test/", { id: "BTC-USD", kind: "crypto", symbol: "BTC", name: "BTC-USD" }), "https://x.test/?tab=markets&s=BTC-USD&k=crypto&sym=BTC");
});

test("listing facts from Yahoo's chart meta, missing fields stay null", () => {
  const m = seriesMetaOf({ chart: { result: [{ meta: { fullExchangeName: "NasdaqGS", currency: "USD", instrumentType: "EQUITY", regularMarketVolume: 1234, regularMarketTime: 1700000000 } }] } });
  assert.deepEqual(m, { exchange: "NasdaqGS", currency: "USD", type: "EQUITY", volume: 1234, dayHigh: null, dayLow: null, at: 1700000000000 });
  assert.equal(seriesMetaOf({}), null);
  assert.equal(seriesMetaOf(null), null);
});

// dataaudit W8 (2026-12-12): a print older than the newest daily bar does not move the day's figures.
import { dayRangeLabel } from "./ticker-header.ts";
test("a stale live print does not stretch the day's range or move the day's change", () => {
  const D = 86_400_000;
  const t0 = Date.parse("2026-12-10T00:00:00Z");
  const bars = [{ t: t0, c: 5200, h: 5250, l: 5150 }, { t: t0 + D, c: 5109, h: 5180, l: 5060 }];
  const stale = headerFigures(bars, 5805, 252, Date.parse("2026-12-04T18:00:00Z"));
  assert.deepEqual([stale.price, stale.dayHigh, stale.dayLow], [5109, 5180, 5060]);
  const fresh = headerFigures(bars, 5200, 252, t0 + D + 3600_000);
  assert.deepEqual([fresh.price, fresh.dayHigh], [5200, 5200]);
  assert.equal(headerFigures(bars, 5200).price, 5200, "no print time given: as before");
  const now = Date.parse("2026-12-12T20:00:00Z");
  assert.equal(dayRangeLabel("2026-12-12", now), "Today's range");
  assert.equal(dayRangeLabel("2026-12-11", now), "Range on Dec 11");
  assert.equal(dayRangeLabel(null, now), "Today's range");
});

test("dataaudit2 M7: a coin's or a future's unfinished day is volume so far, not a whole day", async () => {
  const { volumeSoFarFor } = await import("./ticker-header.ts");
  const six = Date.parse("2026-12-14T06:00:00Z");
  assert.equal(volumeSoFarFor("crypto", "2026-12-14", six), true, "06:00 UTC: a quarter of the coin day");
  assert.equal(volumeSoFarFor("crypto", "2026-12-13", six), false, "yesterday's UTC bar is whole");
  // Futures: the bar is dated by its New York trade date and is whole after the 17:00 ET break.
  assert.equal(volumeSoFarFor("futures", "2026-12-14", Date.parse("2026-12-14T19:00:00Z")), true, "2 PM ET");
  assert.equal(volumeSoFarFor("futures", "2026-12-14", Date.parse("2026-12-14T22:30:00Z")), false, "5:30 PM ET");
  assert.equal(volumeSoFarFor("futures", "2026-12-11", Date.parse("2026-12-14T19:00:00Z")), false);
  // Stocks keep the session rule.
  assert.equal(volumeSoFarFor("equity", "2026-12-14", Date.parse("2026-12-14T19:00:00Z")), volumeSoFar("2026-12-14", Date.parse("2026-12-14T19:00:00Z")));
});
