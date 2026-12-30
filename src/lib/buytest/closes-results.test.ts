// strat1: the registered bars of 2026-12-30-strat1-closes-bench-check, read off the stored results.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { verdictFor } from "../test-ledger.ts";

const ID = "2026-12-30-strat1-closes-bench-check";
const read = (p: string) => JSON.parse(readFileSync(new URL(`../../../research/strat1/bench-${p}.json`, import.meta.url), "utf8"));
type Part = { saidYesToNothing: number; statedShare: number; foundShare: number; meanFound: number; leadOverIt: number; errorSeen: number; runs: number; plantedRuns: number };
type Windows = Record<string, { judged: boolean; partings: number; inWindows: number }>;

test("lines 1, 2, 3 and 5 hold on the stored results, and the ledger says so", async () => {
  const agree = Object.values(read("agree").result) as Array<{ calls: number; different: string[] }>, made = read("made").result;
  assert.equal(agree.reduce((n, x) => n + x.calls, 0), 20_000); assert.equal(made.calls, 18_000);
  assert.equal(agree.reduce((n, x) => n + x.different.length, 0) + made.different.length, 0);
  for (const m of ["coins", "currencies", "commodities"]) for (const o of ["group", "own"]) {
    const r = read(`luck-${m}`).result[o] as Part;
    assert.equal(r.runs, 400); assert.equal(r.plantedRuns, 200);
    assert.ok(r.saidYesToNothing <= 0.075, `${m} ${o}`);
    assert.ok(r.foundShare >= r.statedShare - 0.08, `${m} ${o}`);
    assert.ok(Math.abs(r.meanFound - r.leadOverIt) <= 0.15 * r.leadOverIt + (3 * r.errorSeen) / Math.sqrt(r.plantedRuns), `${m} ${o}`);
  }
  const judged = Object.values(read("windows").result as Windows).filter((x) => x.judged), all = judged.reduce((n, x) => n + x.partings, 0), inside = judged.reduce((n, x) => n + x.inWindows, 0);
  assert.ok(inside / all >= 0.9);
  const v = await verdictFor(ID, [{ id: ID }]);
  assert.equal(v.verdict, "passed"); assert.ok(v.said?.includes(`${inside} of ${all}`));
});
test("the set whose days were held twice was scored again, the first score is kept, and both show no difference", async () => {
  const first = read("agree").result["coins on Coinbase"], again = read("agree-second").result["coins on Coinbase"];
  assert.deepEqual(first.different, []); assert.deepEqual(again.different, []); assert.deepEqual(again.counts, first.counts);
  assert.notEqual(first.firstBench.largestGap, again.firstBench.largestGap, "the first score is not the second one copied");
  assert.match((await verdictFor(ID, [{ id: ID }])).said ?? "", /scored again, both scores are kept/);
});
test("the metals alone do not reach the bar, and the ledger tells it", async () => {
  const r = read("windows").result as Windows, m = ["GC=F", "SI=F", "PL=F"].map((x) => r[x]), all = m.reduce((n, x) => n + x.partings, 0), inside = m.reduce((n, x) => n + x.inWindows, 0);
  assert.ok(inside / all < 0.9);
  assert.ok((await verdictFor(ID, [{ id: ID }])).said?.includes(`${inside} of ${all}`));
});
