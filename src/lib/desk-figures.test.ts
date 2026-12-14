//   node --experimental-strip-types --test src/lib/desk-figures.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { changeSince, dateFractions, drawdowns, exportHoldings, groupAverages, holdingValues, importHoldingsText, monthlyReturns, rangeStats, relativeChange, relativeLine, signedPct, sortQuotes, weightsOf } from "./desk-figures.ts";

const DAY = 86_400_000;
const T0 = Date.parse("2025-01-01T21:00:00Z");
const bars = (closes: number[]) => closes.map((c, i) => ({ t: T0 + i * DAY, c, h: c * 1.01, l: c * 0.99 }));

test("rangeStats: 52-week high and low, averages and ATR from bars", () => {
  const closes = Array.from({ length: 300 }, (_, i) => 100 + i);
  const s = rangeStats(bars(closes));
  assert.ok(s);
  assert.equal(s.last, 399);
  assert.equal(s.high, 399);
  assert.equal(s.low, 148); // the last 252 sessions start at index 48
  assert.equal(s.fromHigh, 0);
  assert.ok(Math.abs(s.vs20! - (399 / 389.5 - 1)) < 1e-12);
  assert.ok(s.vs200! > s.vs50! && s.vs50! > s.vs20!);
  assert.ok(s.atr! > 0 && s.atr! < 0.05);
  assert.equal(s.sessions, 252);
});

test("rangeStats: too few bars, bad bars and a live price", () => {
  assert.equal(rangeStats(bars([1, 2, 3])), null);
  const s = rangeStats([...bars(Array.from({ length: 30 }, () => 10)), { t: T0 + 40 * DAY, c: Number.NaN }], 12);
  assert.ok(s);
  assert.equal(s.high, 12);
  assert.equal(s.highDay, "now");
  assert.equal(s.vs50, null);
  assert.equal(s.vs200, null);
});

test("relativeLine and relativeChange match by day and rebase", () => {
  const own = bars([10, 11, 12, 13]);
  const bench = bars([100, 100, 120, 130]);
  const line = relativeLine(own, bench, 4);
  assert.equal(line[0], 10);
  assert.ok(Math.abs(line[2]! - 10) < 1e-9);
  const rc = relativeChange(own, bench, 4);
  assert.ok(rc && Math.abs(rc.own - 0.3) < 1e-9 && Math.abs(rc.bench - 0.3) < 1e-9);
  assert.deepEqual(relativeLine(own, [], 4), [null, null, null, null]);
  assert.equal(relativeChange(own, [], 4), null);
});

test("sortQuotes puts missing values last in both directions", () => {
  const rows = [
    { symbol: "B", change: 0.02, price: 1, asOf: 2 },
    { symbol: "A", change: -0.05, price: 1, asOf: 1 },
    { symbol: "C", change: Number.NaN, price: 0 },
  ];
  assert.deepEqual(sortQuotes(rows, "change", true).map((r) => r.symbol), ["B", "A", "C"]);
  assert.deepEqual(sortQuotes(rows, "change", false).map((r) => r.symbol), ["A", "B", "C"]);
  assert.deepEqual(sortQuotes(rows, "symbol", false).map((r) => r.symbol), ["A", "B", "C"]);
  assert.deepEqual(sortQuotes(rows, "ret5", true, { A: { ret5: 0.1, ret20: null } }).map((r) => r.symbol), ["A", "B", "C"]);
});

test("groupAverages averages only priced rows", () => {
  const g = groupAverages([{ change: 0.02, price: 1, s: "Tech" }, { change: 0.04, price: 1, s: "Tech" }, { change: 9, price: 0, s: "Tech" }, { change: 0.01, price: 1, s: "" }], (q) => q.s);
  assert.equal(g[0].label, "Tech");
  assert.ok(Math.abs(g[0].avg! - 0.03) < 1e-12);
  assert.equal(g[1].label, "Other");
});

test("holdingValues: value, cost, weights; missing quantity is left out", () => {
  const prices: Record<string, number> = { a: 10, b: 30 };
  const out = holdingValues([{ id: "a", paid: 5, qty: 3 }, { id: "b", paid: 40, qty: 1 }, { id: "c", paid: 1 }], (id) => prices[id] ?? null);
  assert.equal(out.total, 60);
  assert.equal(out.cost, 55);
  assert.equal(out.priced, 2);
  assert.equal(out.rows[0].weight, 0.5);
  assert.equal(out.rows[1].gain, -10);
  assert.equal(out.rows[2].value, null);
  assert.equal(out.rows[2].weight, null);
  assert.equal(holdingValues([], () => null).total, null);
});

test("changeSince starts at the first close on or after the day", () => {
  const b = bars([100, 110, 121]);
  const r = changeSince(b, "2025-01-02");
  assert.ok(r && Math.abs(r.change - 0.1) < 1e-12 && r.from === "2025-01-02");
  assert.equal(changeSince(b, "2026-01-01"), null);
  assert.equal(changeSince(b, ""), null);
});

test("export and import round-trip, and a bare list or junk", () => {
  const text = exportHoldings([{ id: "SPY" }], new Date("2026-12-05T00:00:00Z"));
  assert.deepEqual(importHoldingsText(text), [{ id: "SPY" }]);
  assert.deepEqual(importHoldingsText("[1]"), [1]);
  assert.equal(importHoldingsText("nope"), null);
  assert.equal(importHoldingsText("{}"), null);
});

test("drawdowns: peak, current and worst for both lines", () => {
  const d = drawdowns([{ day: "2026-01-01", value: 100, bench: 100 }, { day: "2026-01-02", value: 120, bench: 90 }, { day: "2026-01-03", value: 90, bench: 99 }]);
  assert.ok(d);
  assert.equal(d.peak, 120);
  assert.equal(d.peakDay, "2026-01-02");
  assert.equal(d.now, -0.25);
  assert.equal(d.worst, -0.25);
  assert.ok(Math.abs(d.benchNow! - -0.01) < 1e-12);
  assert.ok(Math.abs(d.benchWorst! - -0.1) < 1e-12);
  assert.equal(drawdowns([]), null);
});

test("monthlyReturns chains month-end marks and flags the running month", () => {
  const m = monthlyReturns([
    { day: "2026-10-30", value: 1000, bench: 1000 },
    { day: "2026-11-15", value: 1050, bench: 1010 },
    { day: "2026-11-28", value: 1100, bench: 1020 },
    { day: "2026-12-03", value: 990, bench: 1020 },
  ], "2026-12-05");
  assert.equal(m.length, 3);
  assert.equal(m[0].own, null);
  assert.ok(Math.abs(m[1].own! - 0.1) < 1e-12);
  assert.ok(Math.abs(m[1].bench! - 0.02) < 1e-12);
  assert.ok(Math.abs(m[2].own! - -0.1) < 1e-12);
  assert.equal(m[2].running, true);
});

test("dateFractions, weightsOf and signedPct", () => {
  assert.deepEqual(dateFractions(["2026-01-01", "2026-01-02", "2026-01-05"]), [0, 0.25, 1]);
  assert.deepEqual(dateFractions(["2026-01-01"]), [0]);
  assert.deepEqual(weightsOf([{ value: 30 }, { value: 50 }], 20).map((r) => r.weight), [0.3, 0.5]);
  assert.equal(signedPct(Number.NaN), "–");
  assert.equal(signedPct(null), "–");
  assert.equal(signedPct(-0.034), "−3.4%");
});

test("stockSession reads the New York clock and the calendar", async () => {
  const cal = await import("./nyse-calendar.ts");
  const { stockSession } = await import("./desk-figures.ts");
  assert.equal(stockSession(Date.parse("2026-12-04T13:00:00Z"), cal), "pre"); // 8:00 ET Friday
  assert.equal(stockSession(Date.parse("2026-12-04T15:00:00Z"), cal), "regular");
  assert.equal(stockSession(Date.parse("2026-12-04T22:00:00Z"), cal), "after");
  assert.equal(stockSession(Date.parse("2026-12-05T03:00:00Z"), cal), "overnight");
  assert.equal(stockSession(Date.parse("2026-12-05T15:00:00Z"), cal), "closed"); // Saturday
});

test("topMovers splits risers and fallers and skips unpriced rows", async () => {
  const { topMovers } = await import("./desk-figures.ts");
  const m = topMovers([{ change: 0.1, price: 1 }, { change: -0.2, price: 1 }, { change: 0.5, price: null }, { change: 0.05, price: 2 }], 1);
  assert.equal(m.up[0].change, 0.1);
  assert.equal(m.down[0].change, -0.2);
});

test("dataaudit2 W6: the 'Typical daily swing (ATR)' tile is the same Wilder ATR the chart's ATR pane draws", async () => {
  const { atr } = await import("./indicators.ts");
  // 60 sessions with a true range of 1, then 14 with a true range of 3, all closing at 100.
  const rows = Array.from({ length: 74 }, (_, i) => ({ t: T0 + i * DAY, c: 100, h: i < 60 ? 100.5 : 101.5, l: i < 60 ? 99.5 : 98.5 }));
  const s = rangeStats(rows)!;
  const pane = atr(rows.map((r) => r.h), rows.map((r) => r.l), rows.map((r) => r.c), 14);
  const want = (pane[pane.length - 1] as number) / 100;
  assert.ok(Math.abs(s.atr! - want) < 1e-12, `tile ${s.atr} vs pane ${want} (the simple mean of the last 14 read 3.00%)`);
  assert.ok(Math.abs(s.atr! - 0.0229) < 0.0005);
});

test("dataaudit2 M8: chart spans are calendar spans, so a coin's 1Y is a year of its daily bars, not 250 of them", async () => {
  const { spanBarsFor } = await import("./desk-figures.ts");
  const days = (n: number) => Array.from({ length: n }, (_, i) => ({ t: Date.UTC(2025, 0, 1) + i * DAY }));
  assert.equal(spanBarsFor(250, days(800), "equity"), 250);
  assert.equal(spanBarsFor(250, days(800), "futures"), 250);
  assert.equal(spanBarsFor(250, days(800), "crypto"), 362, "250 of 252 sessions a year, in coin days");
  assert.equal(spanBarsFor(60, days(800), "crypto"), 87);
  assert.equal(spanBarsFor(60, days(800), "fx"), 62);
  assert.equal(spanBarsFor(-1, days(800), "crypto"), spanBarsFor(-1, days(800), "equity"), "YTD counts the bars themselves");
});

test("the range block names its closes' source, and says why when it has no figures (stocks6)", async () => {
  const { rangeSourceText } = await import("./desk-figures.ts");
  assert.equal(rangeSourceText({ source: "Yahoo daily chart", olderFrom: "Marketstack, end of day", loading: false, hasStats: true }), "Daily closes: Yahoo daily chart; the older part from Marketstack, end of day.");
  assert.equal(rangeSourceText({ loading: false, hasStats: true }), "Daily closes: Yahoo daily chart.");
  assert.match(rangeSourceText({ loading: true, hasStats: false }), /^Reading the daily closes/);
  assert.equal(rangeSourceText({ loading: false, error: "No price history.", hasStats: false }), "No figures: the daily closes could not be read (No price history).");
  assert.match(rangeSourceText({ loading: false, hasStats: false }), /fewer than two daily closes/);
});
