// The scorer of 2026-12-19-sources2-onchain-history: ranks, Spearman, the combined Z, the sampling and the stored
// results' agreement with the entry's rule. No network.
//   node --experimental-strip-types --test src/lib/onchain-history.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { combinedZ, HORIZON, ranks, samplesOf, spearman, STEP, verdictOf, Z_BAR, type HistDay } from "./onchain-history.ts";
import { onchainHistory } from "./onchain-history-results.ts";

test("ranks share ties; Spearman is 1, -1 and null where it should be", () => {
  assert.deepEqual(ranks([10, 20, 20, 5]), [2, 3.5, 3.5, 1]);
  assert.equal(spearman([1, 2, 3, 4], [10, 20, 30, 40]), 1);
  assert.equal(spearman([1, 2, 3, 4], [4, 3, 2, 1]), -1);
  assert.equal(spearman([1, 2], [1, 2]), null);
  assert.equal(spearman([1, 1, 1], [1, 2, 3]), null);
});

test("combined Z: Fisher z weighted by n - 3, coins under 10 left out", () => {
  const z = combinedZ([{ asset: "A", n: 50, ic: 0.3 }, { asset: "B", n: 8, ic: 0.9 }])!;
  assert.ok(Math.abs(z - Math.atanh(0.3) * Math.sqrt(47)) < 1e-12);
  assert.equal(combinedZ([]), null);
});

test("samples: one every 30 days, entry the next day, exit 30 days after, flows summed over 30 days", () => {
  const days: HistDay[] = [];
  for (let i = 0; i < 200; i++) {
    const day = new Date(Date.UTC(2020, 0, 1) + i * 86_400_000).toISOString().slice(0, 10);
    days.push({ day, price: 100 + i, cap: 1000, mvrv: 1 + i / 100, inUsd: 1, outUsd: 3 });
  }
  const s = samplesOf(days);
  assert.ok(s.length >= 4);
  for (let i = 1; i < s.length; i++) assert.equal((Date.parse(s[i].day) - Date.parse(s[i - 1].day)) / 86_400_000, STEP);
  const at = days.findIndex((d) => d.day === s[0].day);
  assert.ok(Math.abs(s[0].r - Math.log(days[at + HORIZON + 1].price! / days[at + 1].price!)) < 1e-12);
  assert.ok(Math.abs(s[0].m1 - (30 * 2) / 1000) < 1e-12);
});

test("the stored results follow the entry's rule", () => {
  const m = onchainHistory.members;
  assert.equal(onchainHistory.registerId, "2026-12-19-sources2-onchain-history");
  assert.equal(verdictOf(m as never), onchainHistory.verdict);
  for (const k of ["m1", "m2"] as const) for (const sp of ["dev", "held"] as const) assert.equal(m[k][sp].pass, m[k][sp].signedZ != null && m[k][sp].signedZ >= Z_BAR);
});
