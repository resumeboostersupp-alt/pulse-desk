// models9 H8: the kept ablation result drives Today's 10's reasons and method fold by its registered display rule.
import test from "node:test";
import assert from "node:assert/strict";
import { STOCK_FEATURE_WORDS } from "./explosive4.ts";
import { SHORT_REASONS, ablationLines, dropShort, reasonsWithoutShort, M9_ABLATION_ID } from "./m9-explosive4-ablation.ts";
import { m9Explosive4Ablation as R } from "./m9-explosive4-ablation-results.ts";

test("the short-selling reason words are the model's own words for its five short inputs", () => {
  const words = ["shortVolRise", "shortVolMissing", "dtcRank", "siChange", "siMissing"].flatMap((k) => {
    const w = STOCK_FEATURE_WORDS[k as keyof typeof STOCK_FEATURE_WORDS];
    return [w.up, w.down];
  });
  assert.deepEqual([...SHORT_REASONS].sort(), words.sort());
});

test("the kept run: reproduced, earnings help, short selling no measurable help", () => {
  assert.equal(R.registerId, M9_ABLATION_ID);
  assert.equal(R.reproduces, true);
  assert.equal(R.full.auc, 0.8613);
  assert.equal(R.full.brier, 0.041891);
  assert.equal(R.sets.earn.verdict, "helps");
  assert.equal(R.sets.short.verdict, "no measurable help");
  assert.ok((R.sets.earn.brierGain.t ?? 0) >= 2 && (R.sets.earn.brierGain.firstHalf ?? 0) > 0 && (R.sets.earn.brierGain.secondHalf ?? 0) > 0);
  assert.ok((R.sets.earn.pAdj ?? 1) <= 0.1);
});

test("reasons: the short-selling ones are dropped, the rest kept in order", () => {
  const reasons = ["Has jumped 10% in a day often lately", "Among the most heavily shorted by days to cover", "Reports earnings within 5 sessions", "Shorts held rose since the last report"];
  assert.equal(dropShort(R), true);
  assert.deepEqual(reasonsWithoutShort(reasons, R), ["Has jumped 10% in a day often lately", "Reports earnings within 5 sessions"]);
  const helps = { ...R, sets: { ...R.sets, short: { ...R.sets.short, verdict: "helps" } } };
  assert.deepEqual(reasonsWithoutShort(reasons, helps), reasons);
  assert.deepEqual(reasonsWithoutShort(reasons, { ...R, reproduces: false }), reasons);
  assert.deepEqual(reasonsWithoutShort(reasons, null), reasons);
});

test("fold lines: the registered words, with the figures", () => {
  const l = ablationLines(R)!;
  assert.match(l.earn, /^Earnings dates: removing them made the model measurably worse, so part of the history skill comes from earnings dates whose known-since time the history cannot check/);
  assert.match(l.earn, /AUC 0\.8613 with, 0\.8342 without/);
  assert.match(l.short, /removing it changed nothing measurable, so it is not given as a reason here/);
  assert.ok(l.earn.includes(M9_ABLATION_ID) && l.short.includes(M9_ABLATION_ID));
  assert.equal(ablationLines({ ...R, reproduces: false }), null);
});
