import test from "node:test";
import assert from "node:assert/strict";
import { mulberry32 } from "../src/lib/cheap-screen.ts";
import {
  blockStats,
  chartRows,
  groupMean,
  halfCut,
  halfNumbers,
  headline,
  isRefusal,
  latestRun,
  monthEnds,
  monthIndex,
  monthOf,
  outcomes,
  percentile,
  permutation,
  placebo,
  pool,
  pricesFrom,
  logReturns,
  protects,
  verdictOf,
} from "./backtest-entry-spread.mjs";

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`);

test("the measure: all at once against equal parts over the first N months", () => {
  // Horizon 2, spread over 2: start 0 buys at 1 and 2, ends at 4.
  const o = outcomes([1, 2, 4], 2, 2);
  assert.equal(o.length, 1);
  close(o[0].a, 4);
  close(o[0].b, (4 / 1 + 4 / 2) / 2);
  // A falling market: spreading buys cheaper and ends ahead.
  const down = outcomes([8, 4, 2, 1], 3, 3)[0];
  close(down.a, 1 / 8);
  close(down.b, (1 / 8 + 1 / 4 + 1 / 2) / 3);
  assert.ok(down.a < down.b);
  // Spread over 1 is the same as all at once.
  for (const x of outcomes([1, 3, 2, 5, 4, 6], 1, 2)) close(x.a, x.b);
  // Every start with a full horizon, and only those.
  assert.equal(outcomes(Array.from({ length: 30 }, (_, i) => 1 + i), 3, 24).length, 6);
  assert.throws(() => outcomes([1, 2, 3], 4, 2));
});

test("month-end prices: last good price of each month, unfinished month dropped, latest unbroken run kept", () => {
  const rows = [["2026-01-05", 1], ["2026-01-30", 2], ["2026-02-27", null], ["2026-02-26", 3], ["2026-04-30", 4], ["2026-05-29", 5], ["2026-06-02", 6]];
  const m = monthEnds(rows, "2026-06");
  assert.deepEqual(m, [["2026-01", 2], ["2026-02", 3], ["2026-04", 4], ["2026-05", 5]]);
  assert.deepEqual(latestRun(m), { start: "2026-04", prices: [4, 5] });
  assert.equal(monthOf(monthIndex("1999-12") + 1), "2000-01");
  const json = { chart: { result: [{ timestamp: [Date.parse("2026-03-01T05:00:00Z") / 1000], indicators: { adjclose: [{ adjclose: [7] }] } }] } };
  assert.deepEqual(chartRows(json), [["2026-03-01", 7]]);
});

test("percentiles interpolate between ranks, and the halves split the start months in the middle", () => {
  close(percentile([1, 2, 3, 4], 0.1), 1.3);
  close(percentile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(percentile([], 0.5), null);
  assert.equal(halfCut([5, 1, 3, 2]), 3);
  assert.equal(halfCut([4, 4, 1]), 4);
});

test("block standard error: 24-month blocks, part block joins the last", () => {
  const two = [...Array(24).fill(1), ...Array(24).fill(3)];
  const s = blockStats(two);
  assert.equal(s.blocks, 2);
  close(s.mean, 2);
  close(s.se, 1); // sd of block means (sqrt 2) over sqrt 2
  // 50 values still make 2 blocks; the extra two join the second.
  const fifty = [...Array(24).fill(1), ...Array(26).fill(3)];
  const t = blockStats(fifty);
  assert.equal(t.blocks, 2);
  const mean = (24 + 78) / 50;
  close(t.mean, mean);
  close(t.se, Math.sqrt(2 * ((24 / 50) ** 2 * (1 - mean) ** 2 + (26 / 50) ** 2 * (3 - mean) ** 2)));
  // Fewer than two blocks: no standard error.
  assert.equal(blockStats(Array(47).fill(1)).se, null);
  assert.equal(blockStats(Array(47).fill(1)).blocks, 1);
  // Four equal blocks of a constant: zero error.
  assert.equal(blockStats(Array(96).fill(0.5)).se, 0);
});

test("the pass rule: above zero by 2 standard errors in both halves, 4 blocks each, placebo inside", () => {
  const h = (meanLog, se, blocks = 4) => ({ meanLog, se, blocks });
  assert.equal(verdictOf(h(0.02, 0.01), h(0.03, 0.01)), "PASSES");
  assert.equal(verdictOf(h(0.02, 0.0101), h(0.03, 0.01)), "DOES NOT PASS");
  assert.equal(verdictOf(h(-0.02, 0.001), h(0.03, 0.01)), "DOES NOT PASS");
  assert.equal(verdictOf(h(0.02, 0.01, 3), h(0.03, 0.01)), "TOO FEW TO TELL");
  assert.equal(verdictOf(h(0.02, 0.01), h(0.03, 0.01, 3)), "TOO FEW TO TELL");
  assert.equal(verdictOf(h(0.02, 0.01), h(0.03, 0.01), { placeboInside: false }), "VOID");
  assert.equal(verdictOf(h(0.02, 0), h(0.03, 0.01)), "DOES NOT PASS");
  const p = (p10All, p10Spread) => ({ p10All, p10Spread });
  assert.equal(protects(p(0.8, 0.9), p(0.7, 0.75), "DOES NOT PASS"), true);
  assert.equal(protects(p(0.8, 0.9), p(0.7, 0.65), "PASSES"), false);
  assert.equal(protects(p(0.8, 0.9), p(0.7, 0.75), "TOO FEW TO TELL"), null);
});

test("pooling by month, and the fast group mean agrees with it", () => {
  const rng = mulberry32(7);
  const walk = (len) => pricesFrom(Array.from({ length: len }, () => (rng() - 0.48) * 0.1));
  const members = [
    { offset: 100, prices: walk(80) },
    { offset: 120, prices: walk(70) },
    { offset: 90, prices: walk(40) },
  ];
  for (const n of [3, 6, 12]) {
    const pooled = pool(members, n);
    const mean = pooled.series.reduce((s, x) => s + x, 0) / pooled.series.length;
    close(groupMean(members, n), mean, 1e-9);
    const whole = halfNumbers(pooled, () => true);
    // walk(len) makes len + 1 prices; each market has (prices - 24) starts.
    assert.equal(whole.starts, (81 - 24) + (71 - 24) + (41 - 24));
    assert.equal(whole.months, pooled.months.length);
    close(whole.meanLog, mean, 1e-12);
  }
  // Month 100 holds starts from the first and third markets: their mean log ratio.
  const p = pool(members, 3);
  const at = p.months.indexOf(100);
  const one = outcomes(members[0].prices, 3)[0];
  const three = outcomes(members[2].prices, 3)[10];
  close(p.series[at], (Math.log(one.a / one.b) + Math.log(three.a / three.b)) / 2);
});

test("a market that only rises ends ahead all at once; one that only falls ends ahead spread", () => {
  const up = { offset: 0, prices: pricesFrom(Array(200).fill(0.01)) };
  const down = { offset: 0, prices: pricesFrom(Array(200).fill(-0.01)) };
  const u = halfNumbers(pool([up], 6), () => true);
  const d = halfNumbers(pool([down], 6), () => true);
  assert.equal(u.shareAhead, 1);
  assert.equal(d.shareAhead, 0);
  assert.ok(u.meanLog > 0 && d.meanLog < 0);
  assert.ok(u.p10All > u.p10Spread);
  // Prices that do not move over the spread months tie exactly; rounding noise must not count a tie as ahead.
  const flat = { offset: 0, prices: [0.1, 0.1, 0.1, ...Array.from({ length: 30 }, (_, i) => 0.7 + i * 0.013)] };
  const t = halfNumbers(pool([flat], 3), (m) => m === 0);
  assert.equal(t.starts, 1);
  assert.equal(t.shareAhead, 0);
});

test("the placebo: steady growth sits inside its shuffles; a market with long runs sits outside", () => {
  const steady = [{ offset: 0, prices: pricesFrom(Array(120).fill(0.008)) }];
  const s = placebo(steady, [3, 6, 12], mulberry32(1), 50);
  for (const n of [3, 6, 12]) {
    assert.equal(s[n].inside, true);
    close(s[n].lo, s[n].hi, 1e-9);
    assert.equal(s[n].draws, 50);
  }
  // Thirty months down, thirty up, repeated: the true order is far from any shuffle.
  const runs = [];
  for (let k = 0; k < 6; k++) for (let i = 0; i < 30; i++) runs.push(k % 2 ? 0.05 : -0.05);
  const r = placebo([{ offset: 0, prices: pricesFrom(runs) }], [6, 12], mulberry32(2), 200);
  assert.equal(r[6].inside, false);
  assert.equal(r[12].inside, false);
  assert.ok(r[12].lo < r[12].hi);
  // Drift kept and drift removed differ only by the drift for these returns' order.
  assert.ok(Number.isFinite(r[6].driftKept.real));
});

test("permutations are seeded and complete; returns round-trip to prices", () => {
  const a = permutation(10, mulberry32(3));
  const b = permutation(10, mulberry32(3));
  assert.deepEqual(a, b);
  assert.deepEqual([...a].sort((x, y) => x - y), [...Array(10).keys()]);
  const prices = [1, 1.1, 0.9, 1.3];
  pricesFrom(logReturns(prices)).forEach((p, i) => close(p, prices[i], 1e-12));
});

test("a refused read is void and says so", () => {
  assert.equal(isRefusal(403, "application/json"), true);
  assert.equal(isRefusal(429, null), true);
  assert.equal(isRefusal(200, "text/html"), true);
  assert.equal(isRefusal(200, "application/json"), false);
  assert.match(headline({ void: "the price read was refused" }), /^No result: the price read was refused/);
});
