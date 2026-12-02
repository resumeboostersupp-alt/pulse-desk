import test from "node:test";
import assert from "node:assert/strict";
import {
  RULE,
  CANDIDATES,
  COMPANY,
  SECTOR_FUND,
  aboveSma,
  alignCloses,
  asOfIndex,
  bestGroup,
  companyValues,
  compareGroup,
  designRow,
  eligible,
  expandingThirds,
  fifths,
  fitLogistic,
  groupsOf,
  median,
  mulberry32,
  outcomeAt,
  retN,
  runCandidate,
  scoreColumns,
  scoreOf,
  shiftRange,
  shiftedGroups,
  shuffleWithinDates,
  smaGap,
  splitHalves,
  tally,
  topShareMask,
} from "./exploder-lib.mjs";

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

/** A 400-session series with a known shape: a rise to a high at 300, a fall, then a drift. */
function series(n = 400) {
  const c = [];
  for (let k = 0; k < n; k++) {
    let x;
    if (k <= 300) x = 10 + k * 0.1; // 10 .. 40
    else if (k <= 340) x = 40 - (k - 300) * 0.5; // falls to 20 at 340
    else x = 20 + (k - 340) * 0.05 * (k % 2 ? 1 : 0.5);
    c.push(x);
  }
  const v = c.map((_, k) => 100000 + (k % 7) * 1000);
  return { c, v };
}

test("there are 30 candidates, 16 company-level, numbered in register order", () => {
  assert.equal(CANDIDATES.length, 30);
  assert.equal(COMPANY.length, 16);
  CANDIDATES.forEach((c, k) => assert.equal(c.id, k + 1));
  assert.equal(groupsOf(CANDIDATES[0]), 5);
  assert.equal(groupsOf(CANDIDATES[16]), 3);
  assert.equal(groupsOf(CANDIDATES[29]), 12);
  assert.equal(Object.keys(SECTOR_FUND).length, 11);
});

test("the outcome reads only the next 60 closes", () => {
  const c = new Array(70).fill(10);
  c[5] = 10;
  c[40] = 15; // +50% exactly: EXPLODE
  c[50] = 6; // -40% exactly: COLLAPSE
  const o = outcomeAt(c, 5);
  assert.equal(o.explode, true);
  assert.equal(o.collapse, true);
  near(o.ret60, 0);
  const c2 = [...c];
  c2[66] = 100; // session 66 is beyond 5+60=65
  assert.deepEqual(outcomeAt(c2, 5), o);
  c2[40] = 14.99;
  assert.equal(outcomeAt(c2, 5).explode, false);
  assert.equal(outcomeAt(c, 10), null);
});

test("eligibility: 250 sessions behind, 60 ahead, $1 close, $1 million dollar volume", () => {
  const c = new Array(320).fill(2);
  const v = new Array(320).fill(500000); // $1,000,000 a day
  assert.equal(eligible(c, v, 250), true);
  assert.equal(eligible(c, v, 249), false);
  assert.equal(eligible(c, v, 259), true);
  assert.equal(eligible(c, v, 260), false); // 260 + 60 = 320 is past the end
  const v2 = [...v];
  v2[250] = 499999 - 20; // the average over 231..250 drops under $1m
  assert.equal(eligible(c, v2, 250), false);
  const c2 = [...c];
  c2[250] = 0.99;
  assert.equal(eligible(c2, v, 250), false);
});

test("each company reading on a small example", () => {
  const { c, v } = series();
  const spy = c.map((x, k) => 100 * (1 + 0.001 * k + 0.002 * Math.sin(k)));
  const fund = c.map((_, k) => 50 + k * 0.01);
  const i = 360;
  const vals = companyValues(c, v, i, spy, fund);
  near(vals[0], c[i] / c[i - 20] - 1);
  near(vals[1], c[i] / c[i - 60] - 1);
  near(vals[2], c[i - 20] / c[i - 250] - 1);
  near(vals[3], 1 - c[i] / 40); // high 40 at 300
  const lo = Math.min(...c.slice(i - 249, i + 1));
  near(vals[4], c[i] / lo - 1);
  const since = Math.min(...c.slice(300, i + 1));
  near(vals[5], 1 - since / 40);
  const lr = (a, b) => {
    const r = [];
    for (let k = a; k <= b; k++) r.push(Math.log(c[k] / c[k - 1]));
    const m = r.reduce((s, x) => s + x, 0) / r.length;
    return Math.sqrt(r.reduce((s, x) => s + (x - m) ** 2, 0) / (r.length - 1));
  };
  near(vals[6], lr(i - 19, i));
  near(vals[7], lr(i - 19, i) / lr(i - 119, i));
  let a = 0;
  for (let k = i - 4; k <= i; k++) a += c[k] * v[k];
  let b = 0;
  for (let k = i - 64; k <= i - 5; k++) b += c[k] * v[k];
  near(vals[8], a / 5 / (b / 60));
  let g = -Infinity;
  let ups = 0;
  for (let k = i - 19; k <= i; k++) {
    g = Math.max(g, c[k] / c[k - 1] - 1);
    if (c[k] > c[k - 1]) ups += 1;
  }
  near(vals[9], g);
  assert.equal(vals[10], ups);
  near(vals[11], c[i]);
  near(vals[12], vals[0] - (fund[i] / fund[i - 20] - 1));
  // beta by hand
  const rs = [];
  const rm = [];
  for (let k = i - 119; k <= i; k++) {
    rs.push(c[k] / c[k - 1] - 1);
    rm.push(spy[k] / spy[k - 1] - 1);
  }
  const ms = rs.reduce((s, x) => s + x, 0) / 120;
  const mm = rm.reduce((s, x) => s + x, 0) / 120;
  let cov = 0;
  let vm = 0;
  for (let k = 0; k < 120; k++) {
    cov += (rs[k] - ms) * (rm[k] - mm);
    vm += (rm[k] - mm) ** 2;
  }
  near(vals[13], cov / vm);
  const w = c.slice(i - 19, i + 1);
  near(vals[14], (Math.max(...w) - Math.min(...w)) / c[i]);
  assert.equal(vals[15], i - 300);
});

test("days since the high counts from the latest session at the high", () => {
  const c = new Array(300).fill(10);
  c[100] = 20;
  c[200] = 20;
  const v = new Array(300).fill(1e6);
  const vals = companyValues(c, v, 260, null, null);
  assert.equal(vals[15], 60);
  near(vals[5], 0.5);
  assert.ok(Number.isNaN(vals[12])); // no fund
  assert.ok(Number.isNaN(vals[13])); // no SPY
});

test("beta needs 100 paired days; a missing fund day leaves the sector reading blank", () => {
  const { c, v } = series();
  const spy = c.map((x, k) => (k % 4 === 0 ? NaN : 100 + k));
  const fund = c.map(() => 50);
  fund[340] = NaN;
  const vals = companyValues(c, v, 360, spy, fund);
  assert.ok(Number.isNaN(vals[13]));
  assert.ok(Number.isNaN(vals[12]));
});

test("no look-ahead: changing any later price or volume changes no company reading", () => {
  const { c, v } = series();
  const spy = c.map((_, k) => 100 + Math.sin(k));
  const fund = c.map((_, k) => 50 + Math.cos(k));
  for (const i of [250, 300, 333, 360]) {
    const before = companyValues(c, v, i, spy, fund);
    const c2 = [...c];
    const v2 = [...v];
    const s2 = [...spy];
    const f2 = [...fund];
    for (let k = i + 1; k < c.length; k++) {
      c2[k] *= 3;
      v2[k] *= 7;
      s2[k] *= 0.5;
      f2[k] *= 2;
    }
    assert.deepEqual(companyValues(c2, v2, i, s2, f2), before);
    // and the sample rule too
    assert.equal(eligible(c2, v2, i), eligible(c, v, i));
  }
});

test("fifths: ranks within a day, ties share a fifth, blanks sit out", () => {
  assert.deepEqual([...fifths([5, 1, 4, 2, 3, 10, 9, 8, 7, 6])], [2, 0, 1, 0, 1, 4, 4, 3, 3, 2]);
  const t = fifths([1, 1, 1, 1, 2, NaN]);
  assert.deepEqual([...t], [2, 2, 2, 2, 4, -1]); // four tied at mid-rank 1.5 of 5
  assert.deepEqual([...fifths([])], []);
});

test("expanding thirds use only earlier readings; a later change never moves an earlier third", () => {
  const xs = [1, 2, 3, 4, 5, 6, 0.5, 3.5, 7];
  const t = expandingThirds(xs, 6);
  assert.deepEqual([...t], [-1, -1, -1, -1, -1, -1, 0, 1, 2]);
  const ys = Array.from({ length: 400 }, (_, k) => Math.sin(k / 7) + k / 300);
  const base = expandingThirds(ys);
  for (let k = 0; k < 200; k++) assert.equal(base[k], -1);
  const zs = [...ys];
  for (let k = 300; k < 400; k++) zs[k] = 99;
  const changed = expandingThirds(zs);
  assert.deepEqual([...changed.slice(0, 300)], [...base.slice(0, 300)]);
  const withBlank = [...ys];
  withBlank[250] = NaN;
  assert.equal(expandingThirds(withBlank)[250], -1);
});

test("market helpers: n-session return, distance from an average, above the 50-session average", () => {
  const c = [1, 2, 4, 8];
  assert.deepEqual(retN(c, 2).map((x) => (Number.isNaN(x) ? null : x)), [null, null, 3, 3]);
  const g = smaGap([1, 2, 3, 6], 3);
  assert.ok(Number.isNaN(g[1]));
  near(g[2], 3 / 2 - 1);
  near(g[3], 6 / (11 / 3) - 1);
  const a = aboveSma([1, 2, 3, 2], 2);
  assert.deepEqual([...a], [-1, 1, 1, 0]);
  assert.deepEqual(alignCloses(["a", "b", "c"], ["a", "c"], [1, 3]).map((x) => (Number.isNaN(x) ? null : x)), [1, null, 3]);
  assert.equal(asOfIndex(["2024-01-02", "2024-01-03", "2024-01-05"], "2024-01-04"), 1);
  assert.equal(asOfIndex(["2024-01-02", "2024-01-03", "2024-01-05"], "2024-01-03", true), 0);
  assert.equal(asOfIndex(["2024-01-02"], "2024-01-01"), -1);
});

test("the gap: no CHECK date sits within 60 sessions of the last SEARCH date", () => {
  const grid = Array.from({ length: 95 }, (_, k) => 250 + 10 * k);
  const { search, gap, check } = splitHalves(grid);
  assert.equal(search.length, 47);
  assert.deepEqual(gap, [720, 730, 740, 750, 760, 770]);
  assert.equal(check[0], 780);
  assert.equal(search.length + gap.length + check.length, 95);
  const last = search[search.length - 1];
  for (const s of check) assert.ok(s - last > 60);
  // An outcome window from the last SEARCH date ends at last+60, before the first CHECK date's window starts.
  assert.ok(last + 60 < check[0] + 1);
});

test("the median and the seeded generator", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(median([]), null);
  const a = mulberry32(7);
  const b = mulberry32(7);
  for (let k = 0; k < 5; k++) assert.equal(a(), b());
});

/** A panel of stock-days where fifth 4 of a planted condition explodes far more often. */
function plantedPanel({ dates = 96, perDate = 200, base = 0.04, planted = 0.2, seed = 1 } = {}) {
  const rng = mulberry32(seed);
  const groups = [];
  const monthOf = [];
  const hit = [];
  const dateOf = [];
  for (let d = 0; d < dates; d++) {
    const vals = Array.from({ length: perDate }, () => rng());
    const f = fifths(vals);
    for (let s = 0; s < perDate; s++) {
      groups.push(f[s]);
      monthOf.push(Math.floor(d / 2));
      dateOf.push(d);
      hit.push(rng() < (f[s] === 4 ? planted : base) ? 1 : 0);
    }
  }
  const n = groups.length;
  const searchMask = new Uint8Array(n);
  const checkMask = new Uint8Array(n);
  dateOf.forEach((d, r) => {
    if (d < dates / 2) searchMask[r] = 1;
    else if (d >= dates / 2 + 6) checkMask[r] = 1;
  });
  const rowsByDate = Array.from({ length: dates }, () => []);
  dateOf.forEach((d, r) => rowsByDate[d].push(r));
  return { groups: Int8Array.from(groups), monthOf: Int32Array.from(monthOf), hit: Uint8Array.from(hit), searchMask, checkMask, rowsByDate, nMonths: dates / 2, n };
}

test("a planted effect carries and confirms; a flat condition does not", () => {
  const p = plantedPanel();
  const rng = mulberry32(3);
  const r = runCandidate({ ...p, nGroups: 5, rng, allGroups: true });
  assert.equal(r.best, 4);
  assert.equal(r.carried, true);
  assert.equal(r.confirmed, true);
  assert.equal(r.search.length, 5);
  const flat = plantedPanel({ planted: 0.04, seed: 9 });
  const f = runCandidate({ ...flat, nGroups: 5, rng });
  assert.equal(f.confirmed, false);
});

test("the placebo confirms nothing once a planted effect's outcomes are shuffled within dates", () => {
  const p = plantedPanel();
  const rng = mulberry32(11);
  let confirmed = 0;
  const draws = 40;
  for (let s = 0; s < draws; s++) {
    const perm = shuffleWithinDates(p.rowsByDate, p.n, rng);
    // every date keeps its own outcome count
    for (const rows of p.rowsByDate.slice(0, 3)) {
      assert.equal(rows.reduce((a, r) => a + p.hit[perm[r]], 0), rows.reduce((a, r) => a + p.hit[r], 0));
    }
    if (runCandidate({ ...p, nGroups: 5, rng, draws: 300, perm }).confirmed) confirmed += 1;
  }
  assert.ok(confirmed / draws <= RULE.placeboMaxShare, `confirmed in ${confirmed} of ${draws}`);
});

test("circular shifts move a market condition's labels against the outcomes", () => {
  const table = [Int8Array.from([0, 1, 2, 0, 1])];
  const g = shiftedGroups(table, Int32Array.from([0, 0, -1]), Int32Array.from([0, 4, 2]), 2);
  assert.deepEqual([...g], [0, 2, -1]); // date 0 now reads date 3's label, date 4 reads date 2's
  const [lo, hi] = shiftRange();
  assert.equal(lo, 13);
  assert.equal(hi, 63);
});

test("compareGroup: a group seen in one month only has no standard error", () => {
  const t = tally(Int8Array.from([0, 0, -1, -1]), Int32Array.from([0, 0, 1, 1]), Uint8Array.from([1, 1, 0, 0]), Uint8Array.from([1, 1, 1, 1]), 1, 2);
  const c = compareGroup(t, 0, mulberry32(1), 100);
  assert.equal(c.rate, 1);
  assert.equal(c.baseRate, 0.5);
  assert.equal(c.lift, 2);
  assert.equal(c.se, null);
  assert.equal(c.groupMonths, 1);
  assert.equal(bestGroup(t), 0);
});

test("the logistic fit recovers known group rates and the top tenth takes exactly a tenth", () => {
  // Two groups: rate 0.1 in the reference, 0.4 in group 1.
  const X = [];
  const y = [];
  for (let k = 0; k < 1000; k++) {
    X.push([0]);
    y.push(k < 100 ? 1 : 0);
  }
  for (let k = 0; k < 1000; k++) {
    X.push([1]);
    y.push(k < 400 ? 1 : 0);
  }
  const fit = fitLogistic(X, y);
  assert.ok(fit.converged);
  near(fit.coef[0], Math.log(0.1 / 0.9), 1e-6);
  near(fit.coef[0] + fit.coef[1], Math.log(0.4 / 0.6), 1e-6);
  const cols = scoreColumns([{ id: 7, nGroups: 3 }, { id: 19, nGroups: 3 }]);
  assert.deepEqual(cols, [{ id: 7, group: 1 }, { id: 7, group: 2 }, { id: 19, group: 1 }, { id: 19, group: 2 }]);
  assert.deepEqual(designRow(cols, (id) => (id === 7 ? 2 : -1)), [0, 1, 0, 0]);
  near(scoreOf([1, 2, 3], [1, 0]), 3);
  const scores = Float64Array.from([5, 5, 5, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 9]);
  const mask = topShareMask(scores, new Uint8Array(20).fill(1), 0.1, mulberry32(2));
  assert.equal(mask.reduce((s, x) => s + x, 0), 2);
  assert.equal(mask[19], 1);
});
