// tests3-d: every month but the broken ones gives back the published figures, no verdict moves, the pages show both
// figures, two programs agree or the difference is in the open, and each planted mistake is caught.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { bbDirectionResults, bbExpansionResults } from "../bb-squeeze-results.ts";
import { bbBreakResults } from "../catboll/bb-break-results.ts";
import { upgradeResults } from "../model-upgrade-results.ts";
import { picksModelsResults } from "../picks-models-results.ts";
import { squeezeRebuiltHistory } from "../squeeze-rebuilt-results.ts";
import { squeezeV2History } from "../squeeze-v2-results.ts";
import { squeezeV3History } from "../squeeze-v3-results.ts";
import { round3dResults as T } from "./round3d-results.ts";
import * as W from "./round3d.ts";

const A = T.squeeze, B = T.bands, src = (f: string) => readFileSync(fileURLToPath(new URL(`../../${f}`, import.meta.url)), "utf8");
const close = (a: number, b: number, by: number, w: string) => assert.ok(Math.abs(a - b) <= by, `${w}: ${a} and ${b}`);

test("with the steady fit, whatever the fault did not touch is as published", () => {
  for (const t of squeezeV2History.targets) { const x = A.mended.v2.find((y) => y.target === t.target)!; if (t.target !== "UP25_10") { close(x.over1.mean!, t.gainV1.mean!, 2e-6, t.target); close(x.over1.t!, t.gainV1.t!, 0.01, t.target); } assert.equal(x.verdict, t.verdict); }
  assert.equal(A.mended.v3.direction.auc, squeezeV3History.direction.auc.v3);
  assert.equal(A.mended.rebuilt.up, squeezeRebuiltHistory.likely.upRate);
});

test("no verdict moves, with the steady fit or on prices as they traded", () => {
  for (const m of [A.mended, A.traded]) {
    assert.deepEqual(m.v2.map((x) => x.verdict), squeezeV2History.targets.map((t) => t.verdict));
    assert.equal(m.v3.up.pass, squeezeV3History.upChance.pass); assert.equal(m.v3.direction.pass, squeezeV3History.direction.pass);
    assert.equal(m.rebuilt.verdict, squeezeRebuiltHistory.verdict);
    assert.equal(m.combined.verdict, picksModelsResults.combined.verdict);
    assert.equal(m.moves.verdict, upgradeResults.bigMove.verdict); assert.equal(m.regime, upgradeResults.regime.verdict);
    assert.ok(m.moves.overSwing.t! < 2.24);
  }
  assert.deepEqual(A.traded.v1.map((x) => x.verdict), A.mended.v1.map((x) => x.verdict));
});

test("the Bollinger studies: as published on the older prices, the same bars on prices as they traded", () => {
  bbExpansionResults.expansion.forEach((e, i) => { close(B.plain.expansion[i].held.ratio!, e.held.ratio!, 1e-4, `${e.h}`); close(B.plain.expansion[i].held.t!, e.held.t!, 0.006, `${e.h} t`); assert.ok(B.traded.expansion[i].held.t! >= 2 && B.traded.expansion[i].dev.t! >= 2); });
  assert.equal(bbDirectionResults.members.some((m) => m.pass), false);
  close(B.plain.volume.held.week!, bbBreakResults.judged.held.filtered.weeklyMean!, 2e-6, "the break on volume");
  for (const m of [B.plain, B.traded]) for (const k of ["trend", "volume"] as const) for (const p of ["dev", "held"] as const) assert.ok(m[k][p].t! < 2, `${k} ${p}`);
  assert.equal(B.traded.breakVerdict, bbBreakResults.verdict);
});

test("every planted mistake breaks a registered limit, and what the programs differ on is named", () => {
  for (const x of [...Object.values(A.planted), ...Object.values(B.planted)]) assert.ok(x > 0);
  assert.deepEqual([Object.keys(A.planted).sort(), Object.keys(B.planted).sort()], [["full", "late", "moved"], ["late", "moved", "nocost"]]);
});

test("the pages carry the older figure and the new ones, and never call them a new pass", () => {
  const sq = src("components/squeeze-watch.tsx"), pm = src("components/picks-models.tsx"), bb = src("components/bb-squeeze.tsx");
  for (const w of ["{V2_STEADY}", "${V3_STEADY}", "${REBUILT_TRADED}"]) assert.ok(sq.includes(w), w);
  for (const w of ["{COMBINED_STEADY}", "{MOVES_STEADY}"]) assert.ok(pm.includes(w), w);
  for (const w of ["{EXPANSION_TRADED}", "{BREAK_TRADED}"]) assert.ok(bb.includes(w), w);
  for (const o of [W.squeezeSteadyLedger(), W.bandsTradedLedger()]) { assert.match(o.said, /nothing here is a new pass/); assert.doesNotMatch(o.said, /undefined|NaN|null/); }
});
