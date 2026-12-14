// The two registered Bollinger squeeze scorers on SYNTHETIC fixtures only (bbsqueeze stage b). No real price is read
// here: the registered data is scored once, in GitHub Actions, by scripts/backtest-bb-squeeze.mjs.
//   node --experimental-strip-types --test src/lib/bb-squeeze-tests.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { breakupTrades, expansion, prepare, verdicts, weekly, type Bars, type ExpansionResult, type DirectionResult } from "./bb-squeeze-tests.ts";

/** Weekdays from 2021-12-02, as many as asked. */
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

function lcg(seed: number) {
  let x = seed;
  return () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
}

/** Bars from a list of daily returns; volume set for $50M a day. */
function barsOf(days: string[], rets: number[], start = 50): Bars {
  const c: number[] = [start];
  for (let i = 1; i < days.length; i++) c.push(c[i - 1] * (1 + rets[i]));
  return { days, open: c, high: c, low: c, close: c, volume: c.map((x) => 50e6 / x) };
}

const DAYS = weekdays(1260);

test("expansion: a world where quiet spells are followed by big moves scores a positive matched difference; a world of steady noise does not", () => {
  const stocks = [];
  for (let k = 0; k < 60; k++) {
    const rnd = lcg(100 + k);
    // Even stocks: always as quiet as a calm spell. Odd stocks: calm for 60 days, then busy for 20, phase-shifted.
    const rets = DAYS.map((_, i) => {
      const phase = (i + k * 7) % 80;
      const amp = k % 2 === 0 || phase < 60 ? 0.004 : 0.05;
      return amp * (rnd() - 0.5) * 3.4;
    });
    stocks.push(prepare(`S${k}`, barsOf(DAYS, rets)));
  }
  const r = expansion(stocks, DAYS, 10);
  assert.ok(r.dev.dates > 20 && r.held.dates > 20, `${r.dev.dates} / ${r.held.dates}`);
  assert.ok((r.held.meanD ?? 0) > 0 && (r.held.t ?? 0) > 2, JSON.stringify(r.held));

  const flat = [];
  for (let k = 0; k < 40; k++) {
    const rnd = lcg(500 + k);
    flat.push(prepare(`F${k}`, barsOf(DAYS, DAYS.map(() => 0.02 * (rnd() - 0.5) * 3.4))));
  }
  const z = expansion(flat, DAYS, 10);
  assert.ok(Math.abs(z.held.t ?? 0) < 3, `noise t ${z.held.t}`);
});

test("direction: a break above the upper band after a squeeze is found once, entered at the next close, held 10 bars, and pays 0.5%", () => {
  const rnd = lcg(9);
  const rets = DAYS.map((_, i) => (i < 1000 ? 0.03 * (rnd() - 0.5) : i < 1100 ? 0.002 * (rnd() - 0.5) : 0));
  // A steady climb from bar 1100: the first close above the upper band comes right after a long quiet spell.
  for (let i = 1100; i < DAYS.length; i++) rets[i] = 0.01;
  const p = prepare("UP", barsOf(DAYS, rets));
  const spy = new Map(DAYS.map((d) => [d, 100]));
  const tr = breakupTrades(p, spy, new Map(), 10);
  const first = tr.filter((t) => !t.filtered);
  const t0 = first.find((t) => p.days.indexOf(t.day) >= 1100)!;
  assert.ok(t0, "the climb after the quiet spell is found");
  const i = p.days.indexOf(t0.day);
  assert.ok(i <= 1102, `signal at ${i}`);
  assert.equal(first.filter((t) => p.days.indexOf(t.day) >= 1100 && p.days.indexOf(t.day) < i + 10).length, 1, "once in 10 bars");
  assert.equal(t0.entryDay, p.days[i + 1]);
  assert.equal(t0.exitDay, p.days[i + 11]);
  assert.ok(Math.abs(t0.net - (p.c[i + 11] / p.c[i + 1] - 1 - 0.005)) < 1e-12);
  assert.ok(Math.abs(t0.excess - t0.net) < 1e-12, "a flat SPY: excess = net");
  // The overlap rule: no second unfiltered trade within 10 bars.
  for (let k = 1; k < first.length; k++) assert.ok(p.days.indexOf(first[k].day) - p.days.indexOf(first[k - 1].day) >= 10);
});

test("weekly cohorts and the worst run", () => {
  const mk = (day: string, excess: number) => ({ s: "X", day, entryDay: day, exitDay: day, net: excess, excess, filtered: true, spyUp: null });
  const w = weekly([mk("2025-01-06", 0.02), mk("2025-01-07", 0), mk("2025-01-13", -0.03), mk("2025-01-20", 0.01)]);
  assert.equal(w.stats.weeks, 3);
  assert.equal(w.stats.trades, 4);
  assert.ok(Math.abs(w.stats.weeklyMean! - (0.01 - 0.03 + 0.01) / 3) < 1e-12);
  assert.ok(Math.abs(w.stats.worstRun! + 0.03) < 1e-12);
});

test("verdicts: a member passes only when it clears its own bar and survives the family's BH step", () => {
  const split = (meanD: number, t: number, ratio: number) => ({ dates: 50, squeeze: 1, other: 1, cells: 1, meanD, t, ratio, unscaledSqueeze: null, unscaledOther: null, byYear: {} });
  const exp = (h: number, t: number, p: number): ExpansionResult => ({ h, dev: split(0.1, 3, 1.1), held: split(0.1, t, 1.1), pHeld: p });
  const ws = (weeklyMean: number, t: number) => ({ trades: 10, weeks: 10, hit: 0.5, meanNet: 0, meanExcess: weeklyMean, weeklyMean, t, worstRun: 0 });
  const dsplit = { filtered: ws(0.01, 1), unfiltered: ws(0, 0), diff: { weeks: 10, mean: 0.01, t: 1.5 }, random: { mean: null, shareAtOrAbove: null }, byYear: {}, byRegime: { spyAbove200: ws(0, 0), spyBelow200: ws(0, 0) } };
  const dir: DirectionResult = { hold: 10, dev: dsplit, held: dsplit, pHeld: 0.16 };
  const v = verdicts([exp(5, 4, 0.00003), exp(10, 2.1, 0.018), exp(20, 1, 0.16)], dir);
  assert.deepEqual(v.map((m) => m.pass), [true, true, false, false]);
});
