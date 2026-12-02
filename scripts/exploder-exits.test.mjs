// Checks on register entry 2026-12-02-exploder-exit-rules: each exit arm on hand-made paths,
// the cost, the paired month-block standard error, and a placebo that can fail.
//   node --test scripts/exploder-exits.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { armExit, sellAt, summarize, pairedMonthSE, placeboTiming, exitPool, halfPasses, parseSplits, splitAfter, COST_EACH } from "./backtest-exploder-exits.mjs";
import { mulberry32 } from "./exploder-lib.mjs";

const KEEP = (1 - COST_EACH) ** 2;
const close = (a, b) => Math.abs(a - b) < 1e-12;
/** A 61-close path: entry 100 at index 0, then `moves` (later closes fill with the last one). */
function path(moves) {
  const c = [100, ...moves];
  while (c.length < 61) c.push(c[c.length - 1]);
  return c;
}

test("HOLD sells at session 60 and pays 0.25% each way", () => {
  const c = path([]);
  c[60] = 120;
  const r = armExit(c, 0, "HOLD");
  assert.ok(close(r.ret, KEEP * 1.2 - 1));
  assert.equal(r.held, 60);
  assert.ok(close(armExit(path([]), 0, "HOLD").ret, KEEP - 1), "a flat path loses exactly the round-trip cost");
  assert.ok(close(KEEP - 1, -0.00499375));
});

test("TRAIL sells at the first close 20% under the highest close since entry, entry close included", () => {
  // Up to 150, then 121 (19.3% off), then 120 (exactly 20% off): sells at 120 on session 4.
  const r = armExit(path([130, 150, 121, 120, 200]), 0, "TRAIL");
  assert.deepEqual(r.exits, [{ s: 4, w: 1 }]);
  assert.ok(close(r.ret, KEEP * 1.2 - 1));
  // Straight down from entry: 80 is 20% under the entry close, which counts as the high.
  assert.deepEqual(armExit(path([90, 80]), 0, "TRAIL").exits, [{ s: 2, w: 1 }]);
  // Never 20% off: held to 60.
  assert.equal(armExit(path([110, 95, 130, 105]), 0, "TRAIL").held, 60);
});

test("STOP sells at the first close 15% or more under entry", () => {
  const r = armExit(path([90, 86, 85, 200]), 0, "STOP");
  assert.deepEqual(r.exits, [{ s: 3, w: 1 }]);
  assert.ok(close(r.ret, KEEP * 0.85 - 1));
  assert.equal(armExit(path([200, 86]), 0, "STOP").held, 60, "a fall from a high that stays above 85 of entry does not trigger");
});

test("TARGET takes the first of +50% or -20%", () => {
  assert.deepEqual(armExit(path([120, 149, 150, 10]), 0, "TARGET").exits, [{ s: 3, w: 1 }]);
  assert.ok(close(armExit(path([120, 149, 150, 10]), 0, "TARGET").ret, KEEP * 1.5 - 1));
  assert.deepEqual(armExit(path([90, 80, 300]), 0, "TARGET").exits, [{ s: 2, w: 1 }]);
  assert.equal(armExit(path([149, 81]), 0, "TARGET").held, 60);
});

test("HALF sells half at +30%, the rest follows TRAIL", () => {
  // 130 on session 1 sells half; high 200 on session 3; 160 (20% off 200) on session 4 sells the rest.
  const r = armExit(path([130, 150, 200, 160]), 0, "HALF");
  assert.deepEqual(r.exits, [{ s: 1, w: 0.5 }, { s: 4, w: 0.5 }]);
  assert.ok(close(r.ret, KEEP * (0.5 * 1.3 + 0.5 * 1.6) - 1));
  assert.equal(r.held, 2.5);
  // Never reaches +30%: behaves as TRAIL.
  const t = armExit(path([110, 88]), 0, "HALF");
  assert.deepEqual(t.exits, armExit(path([110, 88]), 0, "TRAIL").exits);
  // +30% and 20% off the high on the same close: all sold then.
  assert.deepEqual(armExit(path([200, 160]), 0, "HALF").exits, [{ s: 1, w: 0.5 }, { s: 2, w: 0.5 }]);
  assert.deepEqual(armExit(path([100, 170, 136]), 0, "HALF").exits, [{ s: 2, w: 0.5 }, { s: 3, w: 0.5 }]);
  // Never 20% off and +30%: half at +30%, half at session 60.
  assert.deepEqual(armExit(path([131]), 0, "HALF").exits, [{ s: 1, w: 0.5 }, { s: 60, w: 0.5 }]);
});

test("an arm never reads past session 60 and refuses a short path", () => {
  const c = path([]);
  c.push(1); // session 61 crashes; nothing sees it
  assert.equal(armExit(c, 0, "STOP").held, 60);
  assert.throws(() => armExit([100, 101], 0, "HOLD"), RangeError);
});

test("summary shares use the net return", () => {
  const s = summarize([-0.3, -0.29, 0.5, 0.49, 0], [60, 10, 20, 30, 40]);
  assert.equal(s.down30, 0.2);
  assert.equal(s.up50, 0.2);
  assert.equal(s.median, 0);
  assert.equal(s.held, 32);
});

test("sellAt pays the same cost", () => {
  assert.ok(close(sellAt(path([150]), 0, 1), KEEP * 1.5 - 1));
});

test("paired standard error resamples whole months: copying every pick does not shrink it", () => {
  const rng0 = mulberry32(5);
  const diffs = [];
  const months = [];
  for (let m = 0; m < 12; m++) for (let i = 0; i < 30; i++) {
    diffs.push((m % 3) * 0.02 + (rng0() - 0.5) * 0.1);
    months.push(m);
  }
  const one = pairedMonthSE(diffs, months, mulberry32(1), 2000);
  const tenD = [];
  const tenM = [];
  diffs.forEach((d, i) => {
    for (let k = 0; k < 10; k++) {
      tenD.push(d);
      tenM.push(months[i]);
    }
  });
  const ten = pairedMonthSE(tenD, tenM, mulberry32(1), 2000);
  assert.ok(Math.abs(one.se - ten.se) / one.se < 0.15, `${one.se} vs ${ten.se}`);
  assert.ok(close(one.mean, ten.mean));
  assert.equal(one.months, 12);
  // A difference identical in every month has (near) zero spread; one month alone has no SE.
  assert.ok(pairedMonthSE([0.01, 0.01, 0.01, 0.01], [0, 0, 1, 1], mulberry32(2)).se < 1e-12);
  assert.equal(pairedMonthSE([0.01, 0.02], [3, 3], mulberry32(2)).se, null);
});

test("the placebo fails an arm whose timing adds nothing", () => {
  // Steady climbers: STOP never triggers, its exits are all session 60, so the placebo is the arm itself.
  const picks = Array.from({ length: 40 }, (_, i) => ({ c: Array.from({ length: 61 }, (_, t) => 100 + t * (1 + (i % 5))), k: 0 }));
  const res = picks.map((p) => armExit(p.c, p.k, "STOP"));
  const mean = res.reduce((s, r) => s + r.ret, 0) / res.length;
  const pl = placeboTiming(picks, exitPool(res), mean, mulberry32(3));
  assert.equal(pl.beats, false);
  assert.equal(pl.below, 0);
});

test("the placebo fails an exit that only shortens the hold of a rising stock", () => {
  // Every path rises steadily; TARGET sells at +50% around session 25; random sessions drawn from those
  // exits give the same result on average, so timing adds nothing.
  const picks = Array.from({ length: 60 }, () => ({ c: Array.from({ length: 61 }, (_, t) => 100 + 2 * t), k: 0 }));
  const res = picks.map((p) => armExit(p.c, p.k, "TARGET"));
  const mean = res.reduce((s, r) => s + r.ret, 0) / res.length;
  const pl = placeboTiming(picks, exitPool(res), mean, mulberry32(4));
  assert.equal(pl.beats, false);
});

test("the placebo passes an exit that times a spike before a crash", () => {
  // Each path spikes at a different session, then collapses; TARGET sells on the spike. Random sessions
  // drawn from the same exit distribution mostly land off each stock's own spike.
  const rng = mulberry32(9);
  const picks = Array.from({ length: 80 }, () => {
    const at = 5 + Math.floor(rng() * 40);
    const c = Array.from({ length: 61 }, (_, t) => (t < at ? 100 : t === at ? 160 : 60));
    return { c, k: 0 };
  });
  const res = picks.map((p) => armExit(p.c, p.k, "TARGET"));
  const mean = res.reduce((s, r) => s + r.ret, 0) / res.length;
  const pl = placeboTiming(picks, exitPool(res), mean, mulberry32(10));
  assert.equal(pl.beats, true);
});

test("exit pool weighs a half-exit half as much as a full exit", () => {
  assert.deepEqual(exitPool([{ exits: [{ s: 60, w: 1 }] }, { exits: [{ s: 3, w: 0.5 }, { s: 9, w: 0.5 }] }]), [60, 60, 3, 9]);
});

test("the pass rule needs every part", () => {
  const ok = { z: 2.5, median: 0, holdMedian: 0, mean: 0.02, baseHoldMean: 0.01, placeboBeats: true };
  assert.equal(halfPasses(ok), true);
  assert.equal(halfPasses({ ...ok, z: 2.49 }), false);
  assert.equal(halfPasses({ ...ok, median: -0.001 }), false);
  assert.equal(halfPasses({ ...ok, mean: 0.01 }), false);
  assert.equal(halfPasses({ ...ok, placeboBeats: false }), false);
  assert.equal(halfPasses({ ...ok, z: null }), false);
});

test("split events: any split dated after the pick date counts", () => {
  const json = { chart: { result: [{ events: { splits: { 1: { date: 1700000000, numerator: 1, denominator: 10, splitRatio: "1:10" }, 2: { date: 1600000000, numerator: 2, denominator: 1, splitRatio: "2:1" } } } }] } };
  const s = parseSplits(json);
  assert.deepEqual(s.map((x) => x.date), ["2020-09-13", "2023-11-14"]);
  assert.equal(splitAfter(s, "2023-11-13"), true);
  assert.equal(splitAfter(s, "2023-11-14"), false);
  assert.deepEqual(parseSplits({ chart: { result: [{}] } }), []);
});
