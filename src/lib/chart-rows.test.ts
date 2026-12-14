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
