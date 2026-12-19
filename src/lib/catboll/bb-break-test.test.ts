// The catboll volume-break scorer on SYNTHETIC fixtures only. No real price is read here: the registered data is
// scored once, in GitHub Actions, by scripts/backtest-catboll-bb-break.mjs.
//   node --experimental-strip-types --test src/lib/catboll/bb-break-test.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { breakVerdict, prepareV, volumeBreakTrades, volumeMultiple, type BreakResult } from "./bb-break-test.ts";

function weekdays(n: number): string[] {
  const out: string[] = [];
  let t = Date.UTC(2021, 11, 2);
  while (out.length < n) {
    const d = new Date(t);
    if (d.getUTCDay() % 6) out.push(d.toISOString().slice(0, 10));
    t += 86400_000;
  }
  return out;
}

test("volumeMultiple: the break session's volume over the mean of the 20 before; any missing or zero volume gives null", () => {
  const v = [...new Array(20).fill(100), 300];
  assert.equal(volumeMultiple(v, 20), 3);
  assert.equal(volumeMultiple(v, 19), null, "fewer than 20 sessions before");
  const gap = [...v];
  gap[5] = 0;
  assert.equal(volumeMultiple(gap, 20), null);
  assert.equal(volumeMultiple(null, 20), null);
});

test("volumeBreakTrades: one trend-filtered squeeze break gives a comparison trade, and a judged one only with 1.5x volume", () => {
  const days = weekdays(400);
  // A steady uptrend with a little wiggle, then 30 very quiet sessions (a squeeze), then a jump above the upper band.
  const c: number[] = [];
  for (let i = 0; i < 400; i++) {
    if (i < 340) c.push(50 * (1 + 0.001 * i) * (1 + 0.02 * Math.sin(i / 3)));
    else if (i < 370) c.push(c[339] * (1 + 0.0005 * Math.sin(i)));
    else if (i === 370) c.push(c[369] * 1.06);
    else c.push(c[i - 1] * 1.001);
  }
  const spy = new Map(days.map((d, i) => [d, 100 + 0.001 * i]));
  const spy200 = new Map(days.map((d) => [d, true] as const));
  const base = (mult: number) => ({ days, open: c, high: c, low: c, close: c, volume: c.map((x, i) => (i === 370 ? mult : 1) * (50e6 / x)) });
  const heavy = volumeBreakTrades(prepareV("X", base(2)), spy, spy200, 10);
  const light = volumeBreakTrades(prepareV("X", base(1.2)), spy, spy200, 10);
  const breakDay = days[370];
  assert.ok(heavy.some((t) => t.day === breakDay && !t.filtered), "comparison trade on the break day");
  assert.ok(heavy.some((t) => t.day === breakDay && t.filtered), "judged trade with 2x volume");
  assert.ok(light.some((t) => t.day === breakDay && !t.filtered));
  assert.ok(!light.some((t) => t.filtered), "1.2x volume is not a judged trade");
  const tr = heavy.find((t) => t.filtered)!;
  assert.equal(tr.entryDay, days[371]);
  assert.equal(tr.exitDay, days[381]);
  assert.ok(Math.abs(tr.net - (c[381] / c[371] - 1 - 0.005)) < 1e-12);
});

test("breakVerdict: PASS needs both splits t >= 2, a held-out lead over the comparison, and 200 held-out trades", () => {
  const split = (trades: number, mean: number, t: number, dMean: number, dT: number) => ({ filtered: { trades, weeks: 50, hit: 0.5, meanNet: mean, meanExcess: mean, weeklyMean: mean, t, worstRun: 0 }, unfiltered: { trades, weeks: 50, hit: 0.5, meanNet: 0, meanExcess: 0, weeklyMean: 0, t: 0, worstRun: 0 }, diff: { weeks: 50, mean: dMean, t: dT }, random: { mean: null, shareAtOrAbove: null }, byYear: {}, byRegime: { spyAbove200: {} as never, spyBelow200: {} as never } });
  const r = (dev: ReturnType<typeof split>, held: ReturnType<typeof split>): BreakResult => ({ hold: 10, dev, held, pHeld: 0, counts: { breakups: 0, trend: 0, noVolume: 0, judged: 0 } });
  assert.equal(breakVerdict(r(split(500, 0.01, 2.5, 0.01, 1.5), split(300, 0.01, 2.1, 0.004, 1.2))), "PASS");
  assert.equal(breakVerdict(r(split(500, 0.01, 2.5, 0.01, 1.5), split(300, 0.01, 1.9, 0.004, 1.2))), "NO EDGE");
  assert.equal(breakVerdict(r(split(500, 0.01, 2.5, 0.01, 1.5), split(300, 0.01, 2.1, -0.001, 1.2))), "NO EDGE");
  assert.equal(breakVerdict(r(split(500, 0.01, 2.5, 0.01, 1.5), split(150, 0.01, 2.1, 0.004, 1.2))), "TOO FEW");
});
