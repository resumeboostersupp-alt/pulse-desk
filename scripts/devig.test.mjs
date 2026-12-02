// Checks of the pure arithmetic in scripts/backtest-devig.mjs. Run: node --test scripts/devig.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { proportional, powerMethod, shinMethod, logLoss, clusteredMean, passRule, liveAccepts, dayNumber, weekOf, favouriteBand, csvCells, SEASONS, DIVS, makeGroup, groupStat } from "./backtest-devig.mjs";

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const ODDS = [1.5, 4.2, 7.0];

test("registered seasons and divisions", () => {
  assert.equal(SEASONS.length, 20);
  assert.equal(SEASONS[0], "0506");
  assert.equal(SEASONS[19], "2425");
  assert.equal(DIVS.length, 22);
});

test("proportional matches fairTriple's scaling", () => {
  const p = proportional(ODDS);
  const s = 1 / 1.5 + 1 / 4.2 + 1 / 7;
  close(p[0], 1 / 1.5 / s);
  close(p[0] + p[1] + p[2], 1, 1e-15);
});

test("power method sums to 1, k > 1 with a margin, and trims the long shot more", () => {
  const { p, k } = powerMethod(ODDS);
  close(p[0] + p[1] + p[2], 1, 1e-10);
  assert.ok(k > 1);
  const q = proportional(ODDS);
  assert.ok(p[2] < q[2] && p[0] > q[0]);
  // no margin: odds that already add up to 1 give k = 1 and the same chances
  const fair = powerMethod([2, 4, 4]);
  close(fair.k, 1, 1e-9);
});

test("Shin converges, sums to 1, z > 0 with a margin, and equals proportional with no margin", () => {
  const r = shinMethod(ODDS);
  assert.ok(r.converged);
  close(r.p[0] + r.p[1] + r.p[2], 1, 1e-10);
  assert.ok(r.z > 0 && r.z < 0.1);
  const q = proportional(ODDS);
  assert.ok(r.p[2] < q[2]);
  const f = shinMethod([2, 4, 4]);
  close(f.z, 0, 1e-12);
  close(f.p[0], 0.5, 1e-12);
});

test("log loss floors chances at 1e-6", () => {
  close(logLoss([0.5, 0.3, 0.2], 0), Math.log(2));
  close(logLoss([1, 0, 0], 1), -Math.log(1e-6));
});

test("date-clustered SE: two clusters by hand", () => {
  // values 1,3 on date a; 5 on date b. mean 3; residual sums: (1-3)+(3-3) = -2, (5-3) = 2; v = 8; G/(G-1) = 2; se = sqrt(16)/3
  const r = clusteredMean([1, 3, 5], ["a", "a", "b"]);
  close(r.mean, 3);
  close(r.se, 4 / 3);
  assert.equal(r.clusters, 2);
});

test("the date-clustered SE used by the study (groupStat) equals the hand-checked clusteredMean", () => {
  const vals = Float64Array.from([1, 3, 5, -2, 0.5, 4]);
  const days = Int32Array.from([100, 100, 101, 108, 108, 130]);
  const g = makeGroup(Int32Array.from([0, 1, 2, 3, 4, 5]), days);
  const s = groupStat(g, vals, 1, true);
  const ref = clusteredMean([...vals], [...days]);
  close(s.mean, ref.mean, 1e-12);
  close(s.seDate, ref.se, 1e-12);
  assert.equal(s.dates, 4);
  assert.ok(Number.isFinite(s.seBlock) && s.se >= s.seDate && s.se >= s.seBlock);
});

test("pass rule needs both halves at 2.24 and 3 of 4 leagues positive", () => {
  assert.equal(passRule({ halfT: [2.5, 2.3], leagueMeans: [0.1, 0.1, 0.1, -0.1] }).pass, true);
  assert.equal(passRule({ halfT: [2.5, 2.2], leagueMeans: [0.1, 0.1, 0.1, 0.1] }).pass, false);
  assert.equal(passRule({ halfT: [2.5, 2.3], leagueMeans: [0.1, 0.1, -0.1, -0.1] }).pass, false);
  assert.equal(passRule({ halfT: [null, 3], leagueMeans: [1, 1, 1, 1] }).pass, false);
});

test("live acceptance, dates, weeks, bands and CSV cells", () => {
  assert.equal(liveAccepts(ODDS), true);
  assert.equal(liveAccepts([1.2, 1.2, 1.2]), false); // margin far above 20%
  assert.equal(dayNumber("13/08/05"), Math.round(Date.UTC(2005, 7, 13) / 86400000));
  assert.equal(dayNumber("13/08/2005"), dayNumber("13/08/05"));
  assert.equal(dayNumber(""), null);
  const mon = dayNumber("05/08/2024"), sun = dayNumber("11/08/2024");
  assert.equal(weekOf(mon), weekOf(sun));
  assert.equal(weekOf(sun) + 1, weekOf(sun + 1));
  assert.deepEqual([0.4, 0.5, 0.7, 0.8].map((m) => favouriteBand([m, (1 - m) / 2, (1 - m) / 2])), [0, 1, 2, 3]);
  assert.deepEqual(csvCells('E0,"a, b",3'), ["E0", "a, b", "3"]);
});
