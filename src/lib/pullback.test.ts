import assert from "node:assert/strict";
import { test } from "node:test";
import { faultyGap, pullbackCases, pullbackGap, randomPath, PULLBACK } from "./pullback.ts";

test("a pullback day is an uptrend day at the lowest close of its last ten sessions", () => {
  // 230 rising sessions, then two falling ones, then a long rise.
  const rows: Array<[string, number]> = [];
  for (let i = 0; i < 300; i++) {
    const close = i < 230 ? 100 + i : i < 232 ? 329 - 12 * (i - 229) : 305 + (i - 232);
    rows.push([`2000-${String(Math.floor(i / 25) + 1).padStart(2, "0")}-${String((i % 25) + 1).padStart(2, "0")}`, close]);
  }
  const cases = pullbackCases(rows);
  assert.equal(cases[0].day, rows[PULLBACK.line - 1][0]);
  const dips = cases.filter((c) => c.dip).map((c) => c.day);
  // Both falling sessions close below all nine sessions before them; the rising ones never do.
  assert.deepEqual(dips, [rows[230][0], rows[231][0]]);
  assert.ok(Math.abs(cases.find((c) => c.day === rows[231][0])!.fwd - (rows[251][1] / rows[231][1] - 1)) < 1e-12);
});

test("on prices with no memory the measure finds nothing, and the withdrawn one finds an edge that is not there", () => {
  let crossed = 0;
  let faulty = 0;
  const runs = 120;
  for (let seed = 1; seed <= runs; seed++) {
    const cases = pullbackCases(randomPath(seed, 21 * 12 * 18));
    if (Math.abs(pullbackGap(cases).t) >= 2) crossed += 1;
    if (faultyGap(cases).t >= 2) faulty += 1;
  }
  // No entry day can be better than another here, so crossing two standard errors must be rare.
  assert.ok(crossed / runs < 0.05, `crossed on ${crossed} of ${runs}`);
  // The measure that was withdrawn reports an edge on nearly every one of them. This is why it was withdrawn.
  assert.ok(faulty / runs > 0.9, `the faulty measure crossed on ${faulty} of ${runs}`);
});
