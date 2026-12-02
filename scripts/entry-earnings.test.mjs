import test from "node:test";
import assert from "node:assert/strict";
import {
  parseBars, calendarSymbol, isRefusal, dateCheck, reactionIndex, dedupeListings, halfCut, clusteredStat,
  passRule, sizeBin, placeboBeaten, placeboDraws, summarize, armVerdict, headline, mulberry32, median,
} from "./backtest-entry-earnings.mjs";

const close = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

test("parseBars keeps adjusted closes, drops gaps, repeats and late bars", () => {
  const t0 = Date.UTC(2026, 10, 27, 14, 30) / 1000;
  const json = { chart: { result: [{ timestamp: [t0, t0 + 86400 * 3, t0 + 86400 * 3 + 60, t0 + 86400 * 4, t0 + 86400 * 5], indicators: { quote: [{ close: [10, 11, 12, null, 14], volume: [100, 200, 300, 400, 500] }], adjclose: [{ adjclose: [9, 10, 11, 13, 13.5] }] } }] } };
  const b = parseBars(json, "2026-12-01");
  assert.deepEqual(b.days, ["2026-11-27", "2026-11-30"]);
  assert.deepEqual(b.closes, [9, 11]);
  assert.deepEqual(b.volumes, [100, 300]);
  assert.deepEqual(parseBars({ chart: { result: null } }).days, []);
});

test("symbols and refusals", () => {
  assert.equal(calendarSymbol("BRK.B"), "BRK-B");
  assert.equal(calendarSymbol("BF/B"), "BF-B");
  assert.ok(isRefusal(429, "application/json"));
  assert.ok(isRefusal(200, "text/html; charset=utf-8"));
  assert.ok(!isRefusal(404, "application/json"));
});

test("date check: 1.5x the prior 20-bar average on the day or the next", () => {
  const v = Array(20).fill(100);
  assert.equal(dateCheck([...v, 150, 100], 20), true);
  assert.equal(dateCheck([...v, 149, 100], 20), false);
  assert.equal(dateCheck([...v, 100, 151], 20), true);
  assert.equal(dateCheck([...v, 100], 20), false);
  assert.equal(dateCheck(v, 19), null); // fewer than 20 earlier bars
  assert.equal(dateCheck(v, -1), false); // listed day missing from the bars
});

test("reaction day from the time field, else the larger absolute move", () => {
  const ret = [NaN, 0.01, -0.08, 0.03];
  assert.equal(reactionIndex("time-pre-market", 1, ret), 1);
  assert.equal(reactionIndex("time-after-hours", 1, ret), 2);
  assert.equal(reactionIndex("time-not-supplied", 1, ret), 2);
  assert.equal(reactionIndex("time-not-supplied", 2, ret), 2);
  assert.equal(reactionIndex("time-not-supplied", 0, ret), 1);
  assert.equal(reactionIndex("time-not-supplied", 1, [0, 0.02, 0.02]), 1); // tie goes to the listed day
  assert.equal(reactionIndex("", 5, ret), null);
});

test("duplicate listings within 10 sessions are dropped", () => {
  assert.deepEqual(dedupeListings([5, 10, 15, 16, 80]), { kept: [5, 16, 80], dropped: 2 });
});

test("halves cut at the middle day", () => {
  assert.equal(halfCut(["d", "a", "c", "b"]), "c");
  assert.equal(halfCut(["a", "b", "c"]), "b");
  assert.equal(halfCut([]), null);
});

test("clustered standard error by month, CR1", () => {
  // Two months: residual sums 1-? computed by hand. xs mean = 2.
  const s = clusteredStat([1, 1, 3, 3], ["m1", "m1", "m2", "m2"]);
  // group sums: -2, +2; ss = 8; G/(G-1) = 2; se = sqrt(16)/4 = 1
  close(s.mean, 2);
  close(s.se, 1);
  close(s.t, 2);
  assert.equal(s.clusters, 2);
  // One cluster: no standard error.
  assert.equal(clusteredStat([1, 2], ["a", "a"]).se, null);
  // Clustering widens the error when a month moves together.
  const iid = clusteredStat([1, 3, 1, 3], ["a", "b", "c", "d"]);
  const lumped = clusteredStat([1, 1, 3, 3], ["a", "a", "b", "b"]);
  assert.ok(lumped.se > iid.se);
});

test("pass rule needs 2.3 SE in both halves, in the arm's direction", () => {
  const h = (t) => ({ t });
  assert.equal(passRule("UP", h(2.3), h(2.5)), true);
  assert.equal(passRule("UP", h(2.29), h(5)), false);
  assert.equal(passRule("UP", h(-3), h(-3)), false);
  assert.equal(passRule("DOWN", h(-2.4), h(-2.3)), true);
  assert.equal(passRule("DOWN", h(-2.4), h(null)), false);
});

test("size bins and the placebo", () => {
  assert.equal(sizeBin(0.049), null);
  assert.equal(sizeBin(0.05), 5);
  assert.equal(sizeBin(0.0599), 5);
  assert.equal(sizeBin(-0.07), -7);
  assert.equal(sizeBin(0.45), 20);
  const draws = Array.from({ length: 100 }, (_, k) => k / 1000);
  assert.equal(placeboBeaten("UP", 0.0955, draws), 0.96);
  assert.equal(placeboBeaten("DOWN", 0.0045, draws), 0.95);
  assert.equal(placeboBeaten("UP", null, draws), null);
  const pools = new Map([["first|5", [1, 1]], ["second|5", []]]);
  const whole = new Map([[5, [3, 3]]]);
  const means = placeboDraws([{ half: "first", bin: 5 }, { half: "second", bin: 5 }], pools, whole, 4, mulberry32(1));
  assert.deepEqual(means, [2, 2, 2, 2]); // second half falls back to the whole-span bin
  assert.equal(placeboDraws([{ half: "first", bin: 9 }], pools, whole, 2, mulberry32(1)), null);
});

test("verdict, summary and headline", () => {
  assert.equal(armVerdict({ n: 10, passes: true, placeboAPasses: false, beaten: 0.95 }), "PASS");
  assert.equal(armVerdict({ n: 10, passes: true, placeboAPasses: true, beaten: 0.99 }), "NO EDGE");
  assert.equal(armVerdict({ n: 10, passes: true, placeboAPasses: false, beaten: 0.94 }), "NO EDGE");
  assert.equal(armVerdict({ n: 0, passes: false, placeboAPasses: false, beaten: null }), "VOID");
  assert.deepEqual(summarize([-1, 2, 3]), { n: 3, avg: 4 / 3, median: 2, sharePositive: 2 / 3 });
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.match(headline({ void: "refused" }), /no result: refused/);
  const arm = (id, verdict) => ({ id, verdict, n: 1200, horizons: { h20: { avg: 0.012 } } });
  const h = headline({ void: null, from: "2021-12-02", to: "2026-12-01", arms: [arm("UP", "NO EDGE"), arm("DOWN", "NO EDGE")] });
  assert.match(h, /has not been a better entry here/);
  assert.match(h, /\+1\.2%/);
  assert.doesNotMatch(h, /\bbuy\b|\bsell\b/i);
});
