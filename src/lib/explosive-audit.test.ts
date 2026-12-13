// The audit's page lines: nothing unless the re-run reproduced the stored history result.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTRACTION_REASONS, auditLines, contractionLine, dropContraction, reasonsShown, type AuditResult, type ContractionResult } from "./explosive-audit.ts";
import { STOCK_FEATURE_WORDS } from "./explosive4.ts";
import { explosiveContraction } from "./explosive-contraction-results.ts";

const base: AuditResult = {
  reproduces: true,
  audit: { rows: 1000, big: 50, splitLikeInFeatureWindow: 7, splitLikeInLabelWindow: 3, bigWithSplitLikeInLabelWindow: 2, rowsUsingEarningsDate: 120, symbolsInCache: 3899, symbolsWithBars: 3700, symbolsEndingEarly: 40 },
  rescore: {
    within: { model: 0.64, vol: 0.55 },
    relative: { rows: 900, hits: 80, model: 0.7, vol: 0.62 },
    top: { model10: { dates: 30, rate: 0.5 }, vol10: { dates: 30, rate: 0.42 }, model50: { dates: 30, rate: 0.3 }, vol50: { dates: 30, rate: 0.27 }, all: 0.05 },
    shared10: 6.2,
    wording: "some of it is timing beyond volatility",
  },
};

test("audit lines: shown only when reproduced, with the registered wording", () => {
  assert.equal(auditLines(null), null);
  assert.equal(auditLines({ ...base, reproduces: false }), null);
  const l = auditLines(base)!;
  assert.match(l.volatility, /AUC of 0\.64 .*recent swings alone, 0\.55\): some of it is timing beyond volatility\./);
  assert.match(l.topTen, /moved 25% 50 in 100 times, the 10 most volatile stocks 42 in 100/);
  assert.match(l.topTen, /shared 6\.2 names a date/);
  assert.match(l.audit, /3 had a split-like day .* 2 of them counted as big moves \(of 50\)/);
});

const abl: ContractionResult = {
  reproduces: true, verdict: "no measurable help",
  judged: { rows: 1000, dates: 35, big: 60 },
  full: { auc: 0.86, brier: 0.0419 }, ablated: { auc: 0.859, brier: 0.04191 },
  brierGain: { mean: 0.00001, t: 0.26, firstHalf: 0.00007, secondHalf: -0.00004, datesPositive: 20 },
};

test("contraction: the literal reason words are exactly the model's words for its three tight-range inputs", () => {
  const words = (["atrRatio", "bbPct", "nr7"] as const).flatMap((k) => [STOCK_FEATURE_WORDS[k].up, STOCK_FEATURE_WORDS[k].down]);
  assert.deepEqual([...CONTRACTION_REASONS].sort(), words.sort());
});

test("contraction: reasons are dropped only after a reproduced run that did not find help", () => {
  const rs = ["Swinging a lot day to day", "Bands at their narrowest in months", "Reports earnings within 5 sessions"];
  assert.deepEqual(reasonsShown(rs, abl), ["Swinging a lot day to day", "Reports earnings within 5 sessions"]);
  assert.deepEqual(reasonsShown(rs, { ...abl, verdict: "helps" }), rs);
  assert.deepEqual(reasonsShown(rs, { ...abl, reproduces: false }), rs);
  assert.deepEqual(reasonsShown(rs, null), rs);
  assert.equal(dropContraction({ ...abl, verdict: "hurts" }), true);
  assert.equal(dropContraction({ ...abl, verdict: "too few to tell" }), false);
});

test("contraction: the fold line states both arms and that the halves disagree", () => {
  const l = contractionLine(abl)!;
  assert.match(l, /changed nothing measurable/);
  assert.match(l, /AUC 0\.8600 with, 0\.8590 without/);
  assert.match(l, /halves of the dates disagree/);
  assert.equal(contractionLine({ ...abl, reproduces: false }), null);
});

test("contraction: the stored run reproduced and its verdict follows the registered rule", () => {
  const c = explosiveContraction as unknown as ContractionResult;
  assert.equal(c.reproduces, true);
  const g = c.brierGain;
  const helps = (g.mean ?? 0) > 0 && (g.t ?? 0) >= 2 && (g.firstHalf ?? 0) > 0 && (g.secondHalf ?? 0) > 0;
  const hurts = (g.mean ?? 0) < 0 && (g.t ?? 0) <= -2 && (g.firstHalf ?? 0) < 0 && (g.secondHalf ?? 0) < 0;
  assert.equal(c.verdict, helps ? "helps" : hurts ? "hurts" : "no measurable help");
});
