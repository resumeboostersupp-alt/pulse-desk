// The server-time rollup (latency round 2026-12-07): buckets, merging, percentiles and the daily check's limits.
//   node --experimental-strip-types --test src/lib/latency.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addDuration, bucketOf, judgeLatency, latencyRows, LATENCY_EDGES_MS, mergeHist, msText, quantileMs, type LatencyHist } from "./latency.ts";

const hist = (...ms: number[]) => ms.reduce<LatencyHist>((h, v) => addDuration(h, v), {});

test("buckets: an edge belongs to the bucket below it; the limits are edges", () => {
  assert.equal(bucketOf(50), 0);
  assert.equal(bucketOf(51), 1);
  assert.equal(bucketOf(0), 0);
  assert.equal(bucketOf(Number.NaN), 0);
  assert.equal(bucketOf(10 ** 6), LATENCY_EDGES_MS.length);
  assert.ok(LATENCY_EDGES_MS.includes(1500) && LATENCY_EDGES_MS.includes(5000));
});

test("percentiles are the upper edge of their bucket; merged counts add", () => {
  const a = hist(10, 20, 30, 40, 45, 60, 70, 80, 90, 1400);
  assert.equal(quantileMs(a, 0.5), 50);
  assert.equal(quantileMs(a, 0.95), 1500);
  const both = mergeHist(a, hist(30_000));
  assert.equal(both.n, 11);
  assert.equal(quantileMs(both, 0.95), Infinity);
  assert.equal(msText(Infinity), "over 20 s");
  assert.equal(msText(300), "at most 300 ms");
  assert.equal(msText(1500), "at most 1.5 s");
  assert.equal(quantileMs({}, 0.5), null);
});

test("judging: amber above 1.5 s, red above 5 s, never on fewer than ten answers; refreshes listed, not judged", () => {
  const rows = latencyRows([
    { fn: "weather", hist: hist(...Array(19).fill(120), 900) },
    { fn: "politics", hist: hist(...Array(18).fill(200), 2500, 2500) },
    { fn: "props", hist: hist(...Array(10).fill(6000)) },
    { fn: "nfl", hist: hist(9000) },
    { fn: "weather.refresh", hist: hist(8000) },
  ]);
  const items = judgeLatency(rows);
  const level = (id: string) => items.find((i) => i.id === id)?.level;
  assert.equal(level("latency-weather"), "green");
  assert.equal(level("latency-politics"), "amber");
  assert.equal(level("latency-props"), "red");
  assert.equal(level("latency-nfl"), "green", "one cold answer is listed, not judged");
  assert.equal(level("latency-weather.refresh"), undefined);
  assert.match(items.find((i) => i.id === "latency-refresh")!.text, /weather median at most 8 s/);
  assert.equal(judgeLatency(undefined)[0].level, "amber");
  assert.equal(judgeLatency([])[0].level, "amber");
});

test("a function at exactly the limit is not over it", () => {
  const rows = latencyRows([{ fn: "x", hist: hist(...Array(20).fill(1500)) }]);
  assert.equal(judgeLatency(rows)[0].level, "green");
});
