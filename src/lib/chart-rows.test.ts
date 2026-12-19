// The price chart's rows: indicators come from the whole history, then the window is cut.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chartRows, hasOhlc, hasVolume, windowHighLow } from "./chart-rows.ts";

const D = 86400_000;
const bars = Array.from({ length: 300 }, (_, i) => ({ t: i * D, c: 100 + i, h: 101 + i, l: 99 + i, o: 100 + i - 0.5, v: 1000 }));

test("a short window keeps averages that need more history than it shows", () => {
  const rows = chartRows(bars, 60);
  assert.equal(rows.length, 60);
  assert.equal(rows[0].t, 240 * D);
  // SMA 200 at bar 240 = mean of closes 41..240 = 100 + 140.5.
  assert.equal(rows[0].sma200, 240.5);
  // SMA 20 at bar 299 = mean of closes 280..299 = 100 + 289.5.
  assert.equal(rows.at(-1)!.sma20, 389.5);
  // VWAP is anchored at the window's first bar: typical price there is that bar's close.
  assert.equal(rows[0].vwap, 340);
  assert.equal(rows[1].chg, 341 / 340 - 1);
  assert.equal(rows[1].up, true);
  assert.deepEqual(rows.at(-1)!.bbBand, [rows.at(-1)!.bbLower, rows.at(-1)!.bbUpper]);
});

test("a window longer than the history shows all of it; empty history gives no rows", () => {
  assert.equal(chartRows(bars, 5000).length, 300);
  assert.equal(chartRows(bars, 5000)[0].sma20, null);
  assert.deepEqual(chartRows([], 60), []);
});

test("candles and volume only when most bars carry them; the window's high and low", () => {
  assert.equal(hasOhlc(bars), true);
  assert.equal(hasOhlc(bars.map((b) => ({ t: b.t, c: b.c }))), false);
  assert.equal(hasVolume(bars), true);
  assert.equal(hasVolume(bars.map((b) => ({ ...b, v: 0 }))), false);
  assert.deepEqual(windowHighLow(bars, 10), { high: 400, low: 389 });
});

test("candles need bars with a real range: 1-minute currency bars with open = high = low = close are drawn as a line (charts-b)", () => {
  const flat = bars.map((b) => ({ t: b.t, c: b.c, o: b.c, h: b.c, l: b.c }));
  assert.equal(hasOhlc(flat), false);
  // a third flat still counts as candles
  const mixed = bars.map((b, i) => (i % 3 === 0 ? { t: b.t, c: b.c, o: b.c, h: b.c, l: b.c } : b));
  assert.equal(hasOhlc(mixed), true);
});

// charts-d: the Bollinger squeeze (the Swing tab's definition: width in the narrowest 20% of its own past 250 sessions)
// and relative volume (the bar's volume against the mean of the 20 bars before it).
test("chartRows: squeeze flag from the width percentile, same numbers as the Swing tab", async () => {
  const { bollingerWidthPercentile } = await import("./indicators.ts");
  // 300 noisy bars, then 40 nearly flat ones: the band narrows to the narrowest of its year.
  const bars = Array.from({ length: 340 }, (_, i) => ({ t: i * 86_400_000, c: i < 300 ? 100 + 8 * Math.sin(i / 3) + (i % 7) : 100 + (i % 2) * 0.05 }));
  const rows = chartRows(bars, 340);
  const pct = bollingerWidthPercentile(bars.map((b) => b.c), 20, 2, 250, 250);
  for (let i = 0; i < 340; i++) {
    assert.equal(rows[i].bbPct, pct[i]);
    assert.equal(rows[i].bbSqueeze, pct[i] == null ? null : (pct[i] as number) <= 0.2);
  }
  assert.equal(rows[200].bbSqueeze, null, "fewer than 250 earlier widths: no reading");
  assert.equal(rows[339].bbSqueeze, true);
});

test("chartRows: relative volume against the 20 bars before, null without 20 volumes or on a zero mean", () => {
  const bars = Array.from({ length: 30 }, (_, i) => ({ t: i, c: 10, v: i === 25 ? 3000 : 1000 }));
  const rows = chartRows(bars, 30);
  assert.equal(rows[19].relVol, null);
  assert.equal(rows[20].relVol, 1);
  assert.equal(rows[25].relVol, 3);
  assert.equal(rows[26].relVol, 1000 / ((19 * 1000 + 3000) / 20));
  const quiet = chartRows(Array.from({ length: 25 }, (_, i) => ({ t: i, c: 10, v: i < 24 ? 0 : 50 })), 25);
  assert.equal(quiet[24].relVol, null);
  const none = chartRows(Array.from({ length: 25 }, (_, i) => ({ t: i, c: 10 })), 25);
  assert.equal(none[24].relVol, null);
});

test("catboll: %B and bandwidth ride on every row, and a squeeze break is marked on its bar only", async () => {
  const { bollinger } = await import("./indicators.ts");
  const n = 330;
  const c: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i < 290) c.push(40 * (1 + 0.0015 * i) * (1 + 0.03 * Math.sin(i / 2.3)));
    else if (i < 320) c.push(c[289] * (1 + 0.001 * Math.sin(i)));
    else if (i === 320) c.push(c[319] * 1.05);
    else c.push(c[i - 1] * 1.002);
  }
  const rows = chartRows(c.map((x, i) => ({ t: i, c: x })), n);
  const bb = bollinger(c, 20, 2);
  assert.equal(rows[300].bbPctB, bb.pctB[300]);
  assert.equal(rows[300].bbWidth, bb.width[300]);
  assert.equal(rows[320].bbBreak, 1, "the first close above the upper band after the quiet spell");
  assert.equal(rows[321].bbBreak, null, "a second close above is not a new break");
  assert.equal(rows.filter((r) => r.bbBreak != null).length >= 1, true);
});
