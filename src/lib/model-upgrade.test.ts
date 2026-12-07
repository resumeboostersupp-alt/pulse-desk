// The 2026-12-07 model upgrades (brief models3): the stored results' shape and honesty, the plain words built from
// them, and the scorecard's list of models.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { BIG_MOVE_ID, BOOST_ID, REGIME_ID, UPGRADE_IDS, bigMoveAnswer, boostLine, regimeLine, upgradeVerdict, type BigMoveRun, type RegimeRun } from "./model-upgrade.ts";
import { upgradeResults } from "./model-upgrade-results.ts";
import { SCORECARD, forwardOf, lastTested, standingOf, type ScoreVerdict } from "./model-scorecard.ts";
import { LEDGER } from "./test-ledger.ts";

const register = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")) as { entries: Array<Record<string, unknown> & { id: string }> }).entries;

test("the three upgrades are registered, mapped in the ledger, and each results part names its own entry", () => {
  const ids = new Set(register.map((e) => e.id));
  for (const id of UPGRADE_IDS) {
    assert.ok(ids.has(id), `${id} is not registered`);
    assert.ok(LEDGER[id], `${id} has no ledger mapping`);
  }
  assert.equal(upgradeResults.bigMove.registerId, BIG_MOVE_ID);
  assert.equal(upgradeResults.boost.registerId, BOOST_ID);
  assert.equal(upgradeResults.regime.registerId, REGIME_ID);
});

test("each scored part was scored against the register entry exactly as it stands (append-only)", () => {
  for (const r of [upgradeResults.bigMove, upgradeResults.boost, upgradeResults.regime]) {
    if (r.status !== "scored") continue;
    const e = register.find((x) => x.id === r.registerId);
    assert.ok(e);
    assert.equal(createHash("sha256").update(JSON.stringify(e)).digest("hex"), r.entrySha256, `${r.registerId} changed after it was scored`);
    assert.ok(upgradeVerdict(r) != null, `${r.registerId}: ${String(r.verdict)}`);
  }
});

test("the boosted-trees run checked its copied walk against the engine's", () => {
  const b = upgradeResults.boost;
  if (b.status !== "scored") return;
  assert.ok(b.selfCheck && b.selfCheck.maxDiff <= 1e-12 && b.selfCheck.months === b.months);
  assert.equal(b.monthly.length, b.months);
});

test("the regime run reproduced the combined model before it judged anything", () => {
  const r = upgradeResults.regime;
  if (r.status !== "scored") return;
  assert.equal(r.reproduced?.ok, true);
});

const bigBase = (over: Partial<BigMoveRun>): BigMoveRun => ({
  registerId: BIG_MOVE_ID, status: "scored", generatedAt: "2026-12-07T00:00:00Z", entrySha256: "x", verdict: "did not pass", headline: "h", why: [],
  rows: 1, dropped: 0, bigLabels: 1, predictedFrom: null, predictedTo: null, vsVol: null, vsBase: null, placebo: null, sides: null,
  topTenth: { dates: 1, up: 0.05, down: 0.03, big: 0.08, allUp: 0.02, allDown: 0.01, allBig: 0.03 }, weights: null, trials: null, ...over,
});

test("the big-move answer is about size only and is a chance only when its test passed", () => {
  const pass = bigMoveAnswer(bigBase({ verdict: "passed" }));
  assert.match(pass.answer, /Size, not direction/);
  assert.match(pass.answer, /cannot tell up from down/);
  assert.doesNotMatch(pass.answer, /\b(will rise|will fall|go up|go down)\b/i);
  const fail = bigMoveAnswer(bigBase({ verdict: "did not pass" }));
  assert.match(fail.answer, /^No chance is shown/);
  assert.equal(fail.trust, "tested, no edge");
  assert.equal(bigMoveAnswer(bigBase({ status: "not yet run", verdict: null })).trust, "untested");
});

test("the boosted list's line never calls a failed list a pass", () => {
  const b = upgradeResults.boost;
  const line = boostLine(b);
  if (upgradeVerdict(b) !== "passed") assert.doesNotMatch(line, /passed/);
});

test("the regime line names a regime only when it depends", () => {
  const base: RegimeRun = { registerId: REGIME_ID, status: "scored", generatedAt: null, entrySha256: null, verdict: "too few to tell", headline: "", why: [], dates: 2, reproduced: null, trials: null, regimes: [
    { id: "vix20", words: "when fear was high", datesOn: 3, datesOff: 80, gainOn: 1, gainOff: 0, b: 1, t: 1, earlyB: 1, lateB: 1, placeboT: 0, verdict: "too few to tell" },
    { id: "spy200", words: "when the market was falling", datesOn: 3, datesOff: 80, gainOn: 1, gainOff: 0, b: 1, t: 1, earlyB: 1, lateB: 1, placeboT: 0, verdict: "too few to tell" },
  ] };
  assert.match(regimeLine(base), /^Too few dates/);
  const dep = { ...base, verdict: "passed in part" as const, regimes: [{ ...base.regimes[0], verdict: "depends" as const }, { ...base.regimes[1], verdict: "no dependence" as const }] };
  assert.match(regimeLine(dep), /helped more when fear was high/);
});

test("the scorecard lists only registered tests, each model once, every entry the ledger can read", () => {
  const ids = new Set(register.map((e) => e.id));
  const seen = new Set<string>();
  for (const m of SCORECARD) {
    assert.ok(!seen.has(m.id), `${m.id} twice`);
    seen.add(m.id);
    assert.ok(m.history.length > 0, `${m.name} has no history test`);
    for (const id of [...m.history, ...m.forward]) {
      assert.ok(ids.has(id), `${m.name}: ${id} is not registered`);
      assert.ok(LEDGER[id], `${m.name}: ${id} has no ledger mapping`);
    }
  }
});

test("scorecard words: a pass is counted, a model with no forward record says so", () => {
  const m = SCORECARD.find((x) => x.id === "combined")!;
  const by = new Map<string, ScoreVerdict>([
    ["2026-12-07-combined-passed-signals-history", { id: "a", verdict: "passed", date: "2026-12-07" }],
    ["2026-12-07-combined-regime-history", { id: "b", verdict: "too few to tell", date: "2026-12-07" }],
  ]);
  assert.equal(standingOf(m, by).tone, "pass");
  assert.match(standingOf(m, by).words, /passed 1 of 2 tests/);
  assert.match(forwardOf(m, by), /^none kept yet/);
  assert.equal(lastTested(m, by), "2026-12-07");
  const sq = SCORECARD.find((x) => x.id === "squeeze")!;
  assert.match(forwardOf(sq, new Map(sq.forward.map((id) => [id, { id, verdict: "running", date: "2026-12-07" }]))), /2 records: 2 filling in, nothing decided/);
  assert.equal(standingOf(sq, new Map()).tone, "open");
  const w = SCORECARD.find((x) => x.id === "weather")!;
  assert.match(forwardOf(w, new Map([["2026-12-02-weather-forward-nbm", { id: "x", verdict: "not yet run", date: "2026-12-02" }]])), /1 record: 1 written down but not started/);
});
