// node --test scripts/onchain-atlas.test.mjs
// Checks of the pure arithmetic in scripts/backtest-onchain-atlas.mjs (no network, no archive read).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  isReserved, HOLDOUT_SALT, payoutLabel, archiveLabel, wilson, normInv, copulaDraw, holm, cellStats, clusterSE, callData, shortList,
} from "./backtest-onchain-atlas.mjs";

test("holdout: lower half of sha256(condition_id + salt) is reserved, about half of ids", () => {
  const c = "0x" + "ab".repeat(32);
  const h = createHash("sha256").update(c + HOLDOUT_SALT).digest();
  assert.equal(isReserved(c), h[0] < 0x80);
  let n = 0; for (let i = 0; i < 4000; i++) if (isReserved("0x" + i.toString(16).padStart(64, "0"))) n++;
  assert.ok(n > 1850 && n < 2150, `reserved ${n} of 4000`);
});

test("payout labels: only [1,0] and [0,1] are usable; splits and unresolved are dropped", () => {
  assert.deepEqual(payoutLabel(1n, 1n, 0n), { kind: "usable", y: 1 });
  assert.deepEqual(payoutLabel(1n, 0n, 1n), { kind: "usable", y: 0 });
  assert.equal(payoutLabel(2n, 1n, 1n).kind, "split or 50/50");
  assert.equal(payoutLabel(0n, 0n, 0n).kind, "not resolved on chain");
  assert.equal(payoutLabel(0n, null, null).kind, "condition not prepared");
  assert.equal(payoutLabel(2n, 2n, 0n).kind, "other payout");
  assert.equal(payoutLabel(null, 1n, 0n).kind, "no answer");
});

test("archive labels: exactly one 1 and one 0", () => {
  assert.equal(archiveLabel('["1", "0"]'), 1);
  assert.equal(archiveLabel('["0", "1"]'), 0);
  assert.equal(archiveLabel('["0.5", "0.5"]'), null);
  assert.equal(archiveLabel('["0.999", "0.001"]'), null);
  assert.equal(archiveLabel("not json"), null);
});

test("Wilson interval matches a hand value", () => {
  const w = wilson(81, 100);
  assert.ok(Math.abs(w.lo - 0.7222) < 1e-3 && Math.abs(w.hi - 0.8749) < 1e-3, JSON.stringify(w));
  const all = wilson(49, 49);
  assert.ok(Math.abs(all.hi - 1) < 1e-12);
  assert.ok(Math.abs(all.lo - 0.9273) < 1e-3);
});

test("normInv inverts the normal CDF", () => {
  assert.ok(Math.abs(normInv(0.5)) < 1e-12);
  assert.ok(Math.abs(normInv(0.975) - 1.959964) < 1e-5);
  assert.ok(Math.abs(normInv(0.01) + 2.326348) < 1e-5);
});

test("copula draw: each row comes true at its price on average, and clusters move together", () => {
  const rows = []; for (let c = 0; c < 50; c++) for (let m = 0; m < 20; m++) rows.push({ market: `${c}-${m}`, cluster: `k${c}`, p: 0.3 });
  let ones = 0, n = 0; const clusterMeans = [];
  for (let s = 1; s <= 40; s++) {
    const ys = copulaDraw(rows, s);
    for (const y of ys) { ones += y; n++; }
    for (let c = 0; c < 50; c++) clusterMeans.push(ys.slice(c * 20, c * 20 + 20).reduce((a, b) => a + b, 0) / 20);
  }
  assert.ok(Math.abs(ones / n - 0.3) < 0.02, `rate ${ones / n}`);
  const mean = clusterMeans.reduce((a, b) => a + b, 0) / clusterMeans.length;
  const v = clusterMeans.reduce((a, b) => a + (b - mean) ** 2, 0) / clusterMeans.length;
  assert.ok(v > (0.3 * 0.7) / 20 * 2, `cluster-mean variance ${v} should exceed the independent value`);
  assert.deepEqual(copulaDraw(rows, 7), copulaDraw(rows, 7));
});

test("cell statistic: came minus said and a cluster SE", () => {
  const rows = [
    { event: "a", cluster: "x", p: 0.2 }, { event: "b", cluster: "x", p: 0.4 },
    { event: "c", cluster: "y", p: 0.6 }, { event: "d", cluster: "z", p: 0.8 },
  ];
  const st = cellStats(rows, [0, 1, 1, 1]);
  assert.equal(st.markets, 4); assert.equal(st.clusters, 3);
  assert.ok(Math.abs(st.said - 0.5) < 1e-12 && Math.abs(st.came - 0.75) < 1e-12 && Math.abs(st.gap - 0.25) < 1e-12);
  // cluster residual sums: x = (0-0.2)+(1-0.4) = 0.4, y = 0.4, z = 0.2; minus gap x W: 0.4-0.5, 0.4-0.25, 0.2-0.25
  const e = [-0.1, 0.15, -0.05], se = Math.sqrt((e.reduce((a, b) => a + b * b, 0) * 3) / 2) / 4;
  assert.ok(Math.abs(st.se - se) < 1e-12);
  assert.ok(Math.abs(clusterSE(Float64Array.from([0.4, 0.4, 0.2]), Float64Array.from([2, 1, 1]), 4, 0.25) - se) < 1e-12);
});

test("Holm: k-th smallest p against 0.05/(m-k+1), stops at the first miss", () => {
  const h = holm([0.01, 0.04, 0.03, null]);
  assert.equal(h[0].clears, true);  // 0.01 <= 0.05/4
  assert.equal(h[2].clears, false); // 0.03 > 0.05/3
  assert.equal(h[1].clears, false);
  assert.equal(h[3].clears, false);
});

test("short list: |z| >= 2.5, one per category x band, side from the sign", () => {
  const mk = (id, z, gap) => ({ id, st: { z, gap, events: 100 } });
  const sl = shortList([mk("polymarket|a|1d|[0,2)", -4, -0.01), mk("polymarket|a|7d|[0,2)", 3.9, 0.02), mk("polymarket|b|1d|[2,5)", 2.6, 0.01), mk("polymarket|c|1d|[2,5)", 2.4, 0.01)]);
  assert.deepEqual(sl.map((x) => [x.id, x.side]), [["polymarket|a|1d|[0,2)", "no"], ["polymarket|b|1d|[2,5)", "yes"]]);
});

test("eth_call data for the Conditional Tokens getters", () => {
  const c = "0x" + "11".repeat(32);
  assert.equal(callData("payoutDenominator", c), "0xdd34de67" + "11".repeat(32));
  assert.equal(callData("payoutNumerators", c, 1), "0x0504c814" + "11".repeat(32) + "0".repeat(63) + "1");
  assert.throws(() => callData("payoutDenominator", "0x12"));
});

test("copula placebo can fail: ignoring clusters over-detects, the cluster SE does not, and a planted lean is seen", () => {
  const rows = []; for (let c = 0; c < 80; c++) for (let m = 0; m < 25; m++) rows.push({ market: `${c}-${m}`, event: `${c}-${m}`, cluster: `k${c}`, p: 0.2 + (0.2 * ((c * 25 + m) % 17)) / 16 });
  let big = 0, bigNaive = 0;
  for (let s = 1; s <= 100; s++) {
    const ys = copulaDraw(rows, s);
    if (Math.abs(cellStats(rows, ys).z) > 2) big++;
    if (Math.abs(cellStats(rows.map((r) => ({ ...r, cluster: r.market })), ys).z) > 2) bigNaive++;
  }
  assert.ok(big <= 12, `cluster SE: ${big} of 100 seeds with |z| > 2`);
  assert.ok(bigNaive >= 25, `naive SE: ${bigNaive} of 100 seeds with |z| > 2 (should over-detect)`);
  const planted = copulaDraw(rows.map((r) => ({ ...r, p: r.p + 0.1 })), 999);
  assert.ok(cellStats(rows, planted).z > 2, "a 10-point planted lean is seen");
});
