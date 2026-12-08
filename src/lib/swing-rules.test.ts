// The swing setup rules (register 2026-12-08-swing-setups-history / -forward) do exactly what the register says.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FAMILIES, RULES, atr, closeTrigger, dollarVolume, isoWeek, levels, ohlcvPart, qualifies, rsi2, tradeAt, triggers, weeklyMeans, worstFall, type Bars } from "./swing-rules.ts";

const dayAt = (i: number) => new Date(Date.UTC(2023, 0, 2) + i * 86400_000).toISOString().slice(0, 10);
function barsOf(close: number[], opts: { volume?: number; range?: number } = {}): Bars {
  return {
    days: close.map((_, i) => dayAt(i)),
    open: close.map((c, i) => (i ? close[i - 1] : c)),
    high: close.map((c) => c * (1 + (opts.range ?? 0.01))),
    low: close.map((c) => c * (1 - (opts.range ?? 0.01))),
    close,
    volume: close.map(() => opts.volume ?? 1e6),
  };
}

test("RSI(2) uses simple means of the last two changes, 50 when flat", () => {
  assert.equal(rsi2([10, 10, 10], 2), 50);
  assert.equal(rsi2([10, 9, 8], 2), 0);
  assert.equal(rsi2([10, 11, 10.5], 2), (100 * 1) / 1.5);
  assert.equal(rsi2([10, 11], 1), null);
});

test("ATR is the simple mean of 14 true ranges, gaps included", () => {
  const b = barsOf(Array.from({ length: 20 }, () => 100), { range: 0.01 });
  assert.ok(Math.abs((atr(b, 19) ?? 0) - 2) < 1e-9);
  // A gap: the true range reaches back to the previous close.
  b.close[19] = 110;
  b.high[19] = 111;
  b.low[19] = 109;
  assert.ok(Math.abs((atr(b, 19) ?? 0) - (13 * 2 + 11) / 14) < 1e-9);
  assert.equal(atr(b, 13), null);
});

test("qualification: $5, $20M a day, 252 bars, ATR > 0", () => {
  const up = Array.from({ length: 300 }, (_, i) => 50 + i * 0.01);
  assert.equal(qualifies(barsOf(up, { volume: 1e6 }), 299).ok, true); // ~$53M a day
  assert.equal(qualifies(barsOf(up, { volume: 1e5 }), 299).why, "under $20M a day");
  assert.equal(qualifies(barsOf(up.map((c) => c / 20), { volume: 1e8 }), 299).why, "under $5");
  assert.equal(qualifies(barsOf(up), 200).why, "too little history");
  assert.equal(qualifies(barsOf(up), 200, 64).ok, true);
  assert.ok(Math.abs((dollarVolume(barsOf([...Array(20)].map(() => 10)), 19) ?? 0) - 1e7) < 1e-6);
});

test("P fires on a 2-day dip in an uptrend and not in a downtrend", () => {
  const up = Array.from({ length: 260 }, (_, i) => 50 + i * 0.2);
  up.push(up.at(-1)! - 2, up.at(-1)! - 4);
  assert.equal(closeTrigger("P", up, up.map((_, i) => dayAt(i)), up.length - 1, null), true);
  const down = up.map((_, i) => 200 - i * 0.2);
  assert.equal(closeTrigger("P", down, down.map((_, i) => dayAt(i)), down.length - 1, null), false);
});

test("M and RS read SPY on the stock's own days; G's close part is +3%", () => {
  const close = Array.from({ length: 70 }, () => 100);
  const days = close.map((_, i) => dayAt(i));
  const spy = new Map(days.map((d) => [d, 400]));
  close[69] = 84; // -16% over 5 sessions, SPY flat
  assert.equal(closeTrigger("M", close, days, 69, spy), true);
  close[69] = 86;
  assert.equal(closeTrigger("M", close, days, 69, spy), false);
  assert.equal(closeTrigger("M", close, days, 69, null), false);
  const rs = Array.from({ length: 70 }, (_, i) => 50 + i);
  assert.equal(closeTrigger("RS", rs, days, 69, spy), true);
  spy.set(days[69], 900); // SPY up 125% against the stock's 113%: it no longer leads by 30%
  assert.equal(closeTrigger("RS", rs, days, 69, spy), false);
  assert.equal(closeTrigger("G", [100, 103], days, 1, null), true);
  assert.equal(closeTrigger("G", [100, 102.9], days, 1, null), false);
});

test("G's full rule needs the gap at the open, a strong close and 2x volume", () => {
  const close = Array.from({ length: 60 }, () => 100);
  const b = barsOf(close);
  b.open[59] = 104;
  b.close[59] = 106;
  b.high[59] = 106.5;
  b.low[59] = 103.5;
  b.volume[59] = 2.5e6;
  assert.equal(triggers("G", b, 59, null), true);
  b.volume[59] = 1.5e6;
  assert.equal(ohlcvPart("G", b, 59), false);
  b.volume[59] = 2.5e6;
  b.close[59] = 104.2; // held the gap but closed in the lower part of the range
  assert.equal(ohlcvPart("G", b, 59), false);
});

test("V: a breakout above the band after the year's tightest range, on 1.5x volume", () => {
  // A year of wide swings, then a tight week, then a jump.
  const close: number[] = [];
  for (let i = 0; i < 262; i++) close.push(100 + (i % 2 ? 6 : -6));
  for (let i = 0; i < 20; i++) close.push(100 + (i % 2 ? 0.2 : -0.2));
  close.push(104);
  const b = barsOf(close);
  const t = close.length - 1;
  b.volume[t] = 2e6;
  assert.equal(triggers("V", b, t, null), true);
  b.volume[t] = 1.2e6;
  assert.equal(triggers("V", b, t, null), false);
});

test("a trade enters at the next close and ends at the first close beyond stop or target, else the window's end", () => {
  const days = Array.from({ length: 12 }, (_, i) => dayAt(i));
  // ATR 1: stop entry-2, target entry+3.
  const hit = [100, 100, 101, 102, 104, 90, 90, 90, 90, 90, 90, 90];
  const tr = tradeAt(days, hit, 0, 1, 5)!;
  assert.equal(tr.entry, 100);
  assert.equal(tr.reason, "target");
  assert.equal(tr.exitDay, days[4]);
  assert.ok(Math.abs(tr.r - 4 / 2) < 1e-12);
  assert.ok(Math.abs(tr.netR - (4 - 0.5) / 2) < 1e-12);
  assert.ok(Math.abs(tr.net - (0.04 - RULES.cost)) < 1e-12);
  const stop = tradeAt(days, [100, 100, 99, 98, 120, 120, 120, 120], 0, 1, 5)!;
  assert.equal(stop.reason, "stop");
  assert.equal(stop.exit, 98);
  const time = tradeAt(days, [100, 100, 100.5, 101, 99.5, 101, 102, 100], 0, 1, 5)!;
  assert.equal(time.reason, "time");
  assert.equal(time.exitDay, days[6]);
  assert.equal(tradeAt(days, [100, 100, 101], 0, 1, 5), null);
});

test("levels are descriptive: 2 ATR under and 3 ATR over the reference, 1.5 R", () => {
  assert.deepEqual(levels(50, 2), { stop: 46, target: 56, rr: 1.5 });
});

test("weekly means, ISO weeks and the worst fall", () => {
  assert.equal(isoWeek("2024-12-30"), "2025-W01");
  assert.equal(isoWeek("2023-01-01"), "2022-W52");
  assert.equal(isoWeek("2026-12-08"), "2026-W50");
  const w = weeklyMeans([{ entryDay: "2024-01-02", x: 1 }, { entryDay: "2024-01-03", x: 3 }, { entryDay: "2024-01-09", x: -1 }], (t) => t.x);
  assert.deepEqual(w, [{ week: "2024-W01", mean: 2, n: 2 }, { week: "2024-W02", mean: -1, n: 1 }]);
  assert.equal(worstFall([1, -2, 0.5, -1, 3]), -2.5);
});

test("five families, each holding 2 to 20 sessions", () => {
  assert.deepEqual(FAMILIES.map((f) => f.id), ["P", "V", "G", "M", "RS"]);
  for (const f of FAMILIES) assert.ok(f.hold >= 2 && f.hold <= 20, f.id);
});
