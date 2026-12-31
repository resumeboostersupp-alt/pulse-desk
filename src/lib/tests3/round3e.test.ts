// tests3-e: the rerun as published gives back every published figure, on prices as they traded no reading moves, the pages
// show both figures, two programs agree or the difference is in the open, and each planted mistake is caught.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { exploderExitsResults } from "../exploder-exits-results.ts";
import { exploderResults } from "../exploder-results.ts";
import { explosiveH1, explosiveH5Daily, explosiveH6 } from "../explosive-results.ts";
import { explosiveV2Results } from "../explosive-v2-results.ts";
import { explosiveDownsideResults, explosiveV3Results } from "../explosive-v3-results.ts";
import { m8SqueezeVolMatched } from "../m8-squeeze-vol-matched-results.ts";
import { tickerHeaderResults } from "../ticker-header-results.ts";
import { round3eResults as T } from "./round3e-results.ts";
import * as W from "./round3e.ts";

const P = T.plain, N = T.traded, src = (f: string) => readFileSync(fileURLToPath(new URL(`../../components/${f}.tsx`, import.meta.url)), "utf8");

test("run as published, every figure is the published one", () => {
  for (const [k, h] of [["shorted", explosiveH1], ["gaps", explosiveH5Daily], ["bigday", explosiveH6]] as const) assert.deepEqual([P.v1[k].effect, P.v1[k].t, P.v1[k].n], [h.primary.effect, h.primary.t, h.primary.n], k);
  explosiveV2Results.targets.forEach((t, i) => { const x = P.v2.targets[i]; assert.deepEqual([x.verdict, x.slope, x.top, x.top1, x.rows], [t.verdict, t.calibration.slope, t.top20.v2, t.top20.v1, t.rows]); });
  explosiveV3Results.targets.forEach((t, i) => { const x = P.v3.targets[i]; assert.deepEqual([x.verdict, x.slope, x.top, x.over1.mean], [t.verdict, t.calibration.slope, t.top20.v3, t.gainV1.mean]); });
  assert.equal(P.exits.hold, exploderExitsResults.halves.check.arms.HOLD.mean);
  assert.equal(P.score.picks.n, exploderResults.score!.check.n);
  assert.deepEqual([P.header.stockDays, P.header.passed], [tickerHeaderResults.coverage.stockDates, 0]);
  assert.equal(P.matched.jump, m8SqueezeVolMatched!.jumpVerdict);
});

test("on prices as they traded no verdict moves but one that stays a no", () => {
  for (const k of ["shorted", "gaps", "bigday"] as const) assert.equal(N.v1[k].verdict, P.v1[k].verdict);
  assert.deepEqual(N.v2.targets.map((t) => t.verdict), P.v2.targets.map((t) => t.verdict));
  assert.deepEqual(N.v3.targets.map((t) => t.verdict === "PASSED"), P.v3.targets.map((t) => t.verdict === "PASSED"));
  assert.deepEqual(Object.values(N.v3.trees).map((t) => t.verdict), Object.values(P.v3.trees).map((t) => t.verdict));
  assert.equal(N.downside.verdict, explosiveDownsideResults.verdict);
  assert.ok(Object.values(N.exits.rules).every((x) => !x.passes && x.diff < 0));
  assert.deepEqual([N.header.passed, N.matched.jump, N.matched.ret, N.matched.check], [0, "NO EDGE", "NO EDGE", true]);
  assert.deepEqual([T.untouched.coins, T.untouched.earnings, T.untouched.assets], [true, true, true]);
});

test("every planted mistake breaks a registered limit, and what the programs differ on is one date's doing but for one figure", () => {
  assert.ok(T.calendar.plain.length + T.calendar.traded.length <= 1, JSON.stringify(T.calendar));
  assert.deepEqual(Object.keys(T.planted).sort(), ["late", "level", "moved"]);
  for (const x of Object.values(T.planted)) assert.ok(x > 0);
});

test("the pages carry the new figure beside the older one, and never call it a new pass", () => {
  for (const [f, w] of [["explosive-research", "{HYPOTHESIS_TRADED[h]}"], ["explosive-v2", "{V2_TRADED}"], ["explosive-v3", "{V3_TRADED}"], ["exploder-exits", "{EXITS_TRADED}"], ["exploder-forward", "{SCORE_TRADED}"], ["exploder-study", "{SCORE_TRADED}"], ["ticker-header", "{HEADER_TRADED}"], ["squeeze-watch", "${MATCHED_TRADED}"]] as const) assert.ok(src(f).includes(w), `${f}: ${w}`);
  assert.deepEqual(Object.keys(W.HYPOTHESIS_TRADED), ["H1", "H5", "H6"]);
  const o = W.sharpRiseLedger(); assert.match(o.said, /nothing here is a new pass/); assert.doesNotMatch(o.said, /undefined|NaN|null/);
});
