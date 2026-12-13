// The Drivers lean as a weighted model (2026-12-07-drivers-weighted-history): the lean arithmetic, the live mapping,
// and that the page can only show the lean as a tested call when the results file says passed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LINES, type DriverInput } from "./drivers-live.ts";
import { WEIGHTED_ID, W_HORIZONS, W_RULES, clipT, countLine, driversCall, leanOf, wFactsOf, type WFacts, type WeightedHistory } from "./drivers-weighted.ts";
import { driversWeightedHistory } from "./drivers-weighted-results.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));
const none: WFacts = { ret20: null, above20: null, fromHigh: null, up5: null, rvol: null, chg: null, gap: null, dv20: null, secRel5: null, rsplit: null };

test("the card's lines are still the ones the entry registered", () => {
  assert.equal(LINES.nearHigh, -0.05);
  assert.equal(LINES.farFromHigh, -0.5);
  assert.equal(LINES.rvolHot, 2);
  assert.equal(LINES.illiquid, 1e6);
  assert.equal(LINES.sectorLead, 0.01);
  assert.equal(LINES.reverseSplitDays, 365);
  assert.equal(W_RULES.length, 15);
});

test("the lean is the sum of lean x weight; a reading that pointed the other way counts the other way", () => {
  const x: WFacts = { ...none, ret20: 0.15, above20: 1, rvol: 2.5, chg: 0.03 };
  const a = leanOf(x, { momUp: 1, above20: 0.5, rvolUp: 2 });
  assert.equal(a.s, 3.5);
  assert.equal(a.call, "up");
  assert.deepEqual(a.fired.map((f) => f.key), ["momUp", "above20", "rvolUp"]);
  const b = leanOf(x, { momUp: -1, above20: -1.5, rvolUp: 0 });
  assert.equal(b.call, "down");
  assert.equal(leanOf(x, {}).call, "none");
  assert.equal(clipT(7), 3);
  assert.equal(clipT(-9), -3);
  assert.equal(clipT(null), 0);
});

test("live rows map to the history test's readings", () => {
  const s = (v: number) => ({ v, src: "x", at: "2026-12-05" });
  const d = { ret20: s(0.2), above20: { v: true, src: "x", at: null }, fromHigh: s(-0.6), up5: { v: false, src: "x", at: null }, rvol: s(3), chg: s(-0.01), gap: s(0.05), dollarVol: s(5e5), sectorRel5: s(-0.02), supply: { reverseSplit: { day: "2026-06-01", ratio: "1:10", daysAgo: 180 } } } as unknown as DriverInput;
  const f = wFactsOf(d);
  assert.deepEqual(f, { ret20: 0.2, above20: 1, fromHigh: -0.6, up5: 0, rvol: 3, chg: -0.01, gap: 0.05, dv20: 5e5, secRel5: -0.02, rsplit: 1 });
  const fired = W_RULES.filter((r) => r.fire(f)).map((r) => r.key);
  assert.deepEqual(fired, ["momUp", "above20", "farFromHigh", "rvolDown", "gapUp", "illiquid", "sectorLag", "reverseSplit"]);
});

const hz = (h: 5 | 20, verdict: WeightedHistory["horizons"][number]["verdict"]) => ({ h, dates: 100, calledPerDate: 1, upShare: 0.5, early: { from: null, to: null, dates: 50, hit: 0, tHit: 0, x: 0, xNet: 0, tX: 0 }, late: { from: null, to: null, dates: 50, hit: 0, tHit: 0, x: 0, xNet: 0, tX: 0 }, placebo: { early: { hit: 0, t: 0 }, late: { hit: 0, t: 0 }, passes: false }, verdict, why: "", weights: { momUp: 1 }, weightsAsOf: "2026-12-01" });

test("the answer leads with the lean and is a tested call only where the file says passed", () => {
  const x: WFacts = { ...none, ret20: 0.2 };
  const failed = driversCall(x, { status: "scored", horizons: [hz(5, "did not pass"), hz(20, "did not pass")] });
  assert.equal(failed.word, "lean up");
  assert.equal(failed.testedH, null);
  assert.match(failed.trust, /Failed its history test/);
  const passed20 = driversCall(x, { status: "scored", horizons: [hz(5, "did not pass"), hz(20, "passed")] });
  assert.equal(passed20.testedH, 20);
  assert.equal(driversCall({ ...none }, { status: "scored", horizons: [hz(5, "passed"), hz(20, "passed")] }).word, "nothing read");
  assert.equal(driversCall(null, { status: "scored", horizons: [] }).word, "nothing read");
});

test("the results file belongs to the register entry and carries both horizons' newest weights", () => {
  const reg = JSON.parse(readFileSync(`${root}research/register.json`, "utf8")).entries as Array<{ id: string }>;
  assert.ok(reg.some((e) => e.id === WEIGHTED_ID));
  const h = driversWeightedHistory;
  assert.equal(h.registerId, WEIGHTED_ID);
  assert.deepEqual(h.horizons.map((x) => x.h), [...W_HORIZONS]);
  for (const x of h.horizons) {
    assert.ok(["passed", "did not pass", "too few to tell", "void"].includes(x.verdict));
    for (const r of W_RULES) assert.ok(typeof x.weights[r.key] === "number", `${x.h}: weight for ${r.key}`);
  }
  const passedAny = h.horizons.some((x) => x.verdict === "passed");
  const c = driversCall({ ...none, ret20: 0.2 }, h);
  assert.equal(c.testedH != null, passedAny && h.horizons.find((x) => x.h === (c.testedH ?? 0))?.verdict === "passed");
});

test("the plain count beside the lean is named unweighted and says when the two point opposite ways (data audit M8)", () => {
  assert.equal(countLine("lean up", 0, 6), "plain count: 0 up, 6 down (unweighted; the lean weighs each reading by its record, so the two differ)");
  assert.equal(countLine("lean down", 1, 0), "plain count: 1 up, 0 down (unweighted; the lean weighs each reading by its record, so the two differ)");
  assert.equal(countLine("lean up", 3, 1), "plain count: 3 up, 1 down (unweighted)");
  assert.equal(countLine("mixed", 2, 2), "plain count: 2 up, 2 down (unweighted)");
  assert.equal(countLine(null, 0, 0), "plain count: 0 up, 0 down (unweighted)");
});
