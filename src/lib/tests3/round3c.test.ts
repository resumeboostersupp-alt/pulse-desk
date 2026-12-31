// tests3-c: the reruns give back the published figures, no verdict moves, and the pages show both figures.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { explosive4Stocks } from "../explosive4-results.ts";
import { explosiveContraction } from "../explosive-contraction-results.ts";
import { explosiveClosesOnly } from "../explosive-closes-results.ts";
import { m9Explosive4Ablation } from "../m9-explosive4-ablation-results.ts";
import { squeezeV2History } from "../squeeze-v2-results.ts";
import { learn8Bases, learn8Ties } from "../learn/learn8-arms.ts";
import { basesSaid, cardHistoryLine, ruleHistoryShort, tiesNote, tiesSaid } from "../learn/learn8-words.ts";
import { wlResults } from "../learn/wl-model-results.ts";
import { historyClause } from "../rating-evidence.ts";
import * as W from "./round3c.ts";
import { round3cResults as T } from "./round3c-results.ts";

const A = T.first, B = T.second, share = (x: number) => `${(x * 100).toFixed(1)}%`, two = (x: number) => `${Math.abs(x * 100).toFixed(2)}%`;
const src = (f: string) => readFileSync(fileURLToPath(new URL(`../../${f}`, import.meta.url)), "utf8");

test("run as published, the win-rate model and the big-move and squeeze tests give back the published figures", () => {
  for (const h of [20, 5] as const) {
    const old = wlResults!.horizons.find((x) => x.h === h)!.report, now = A.wl[h].plain;
    assert.ok(Math.abs(now.spread - old.spreadAfterCosts.mean!) < 2e-6 && Math.abs(now.auc - old.auc!) < 1e-4, `${h}`);
  }
  const p = explosive4Stocks.groups[0].primary!, q = B.plain.big25;
  assert.deepEqual([q.n, q.auc, q.brier, q.top10Rate], [p.arms!.model!.n, p.arms!.model!.auc, p.arms!.model!.brier, p.arms!.model!.top10Rate]);
  assert.equal(B.plain.inputs.contraction.mean, explosiveContraction.brierGain.mean);
  assert.equal(B.plain.inputs.earn.mean, m9Explosive4Ablation.sets.earn.brierGain.mean);
  assert.equal(B.plain.inputs.short.mean, m9Explosive4Ablation.sets.short.brierGain.mean);
  assert.equal(B.plain.closes.auc, explosiveClosesOnly.history.closes.auc);
  assert.deepEqual(B.plain.squeeze.targets.map((t) => [t.target, t.gainV1, t.slope, t.verdict]), squeezeV2History.targets.map((t) => [t.target, t.gainV1.mean, t.calibration.slope, t.verdict]));
});

test("no verdict moves on prices as they traded", () => {
  const s = A.wl[20].traded; assert.ok(s.spread < 0 && s.auc < 0.5, "the win-rate model still does not pass");
  assert.equal(B.traded.verdict, explosive4Stocks.verdict);
  assert.deepEqual(B.traded.big25.bars, { A: true, B: true, C: true });
  for (const k of ["contraction", "earn", "short"] as const) assert.equal(B.traded.inputs[k].verdict, B.plain.inputs[k].verdict, k);
  assert.deepEqual(B.traded.squeeze.targets.filter((t) => t.verdict !== B.plain.squeeze.targets.find((x) => x.target === t.target)!.verdict || t.differ).map((t) => t.target), ["UP50_20"], "the one target where the two programs differ");
  assert.match(W.SQUEEZE_TRADED, /our two programs differ, so we give both/);
  assert.deepEqual(A.formula.traded.map((x) => x.olderBar), ["holds", "does not hold"]);
  for (const h of [20]) assert.ok(Math.abs(W.baseOf("traded", "Signal card BUY", h)!.gapT) < 2, "the BUYs still show no clear gap");
  assert.match(W.LISTS_DIFFER, /0\.1 points/);
  for (const w of ["BUY", "STRONG BUY"]) for (const h of [5, 20, 60]) assert.ok(Math.abs(W.baseOf("traded", `Signal card ${w}`, h)!.hit - W.baseOf("published", `Signal card ${w}`, h)!.hit) < 0.001, `${w} ${h}`);
});

test("the pages carry the older figure and the one on prices as they traded", () => {
  const b = W.baseOf("traded", "Signal card BUY", 20)!, old = (learn8Bases!.ratings as Array<{ rating: string; h: number; hit: number }>).find((x) => x.rating === "Signal card BUY" && x.h === 20)!;
  for (const l of [cardHistoryLine(learn8Bases, "buy"), ruleHistoryShort(learn8Bases), historyClause("stocks-indicator", "buy")]) if (l) { assert.ok(l.includes(share(old.hit)), l); assert.ok(l.includes(`run again on today's longer list, at prices as they really traded: ${share(b.hit)}`), l); }
  const f = A.formula.traded[0], g = (learn8Ties!.horizons as Array<{ h: number; mean: number }>)[0];
  for (const l of [tiesNote(learn8Ties), tiesSaid(learn8Ties)]) { assert.ok(l.includes(two(g.mean)) && l.includes(two(f.mean)), l); assert.match(l, /no new pass/); }
  assert.match(basesSaid(learn8Bases), /can not be compared/);
  for (const [file, name] of [["components/explosive-today.tsx", "MOVES_TRADED"], ["components/explosive-today.tsx", "INPUTS_TRADED"], ["components/explosive4.tsx", "MOVES_TRADED"], ["components/explosive-closes-fold.tsx", "CLOSES_TRADED"], ["components/squeeze-watch.tsx", "SQUEEZE_TRADED"], ["lib/learn/rating.functions.ts", "modelTraded(held ?? shown)"]]) assert.ok(src(file).includes(`{${name}}`) || src(file).includes(`...${name}`), `${file} ${name}`);
});

test("the words are plain and hold no gap", () => {
  for (const s of [W.MOVES_TRADED, W.INPUTS_TRADED, W.CLOSES_TRADED, W.SQUEEZE_TRADED, W.FORMULA_TRADED, W.LISTS_DIFFER, W.laggardTraded(), ...W.modelTraded("SELL"), ...W.modelTraded("HOLD"), W.winRateTradedLedger().said, W.movesTradedLedger().said]) assert.doesNotMatch(s, /NaN|undefined|null|Infinity|guarantee/, s);
  assert.equal(W.modelTraded("SELL").length, 2); assert.equal(W.modelTraded("HOLD").length, 1);
});
