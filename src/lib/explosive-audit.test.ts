// The audit's page lines: nothing unless the re-run reproduced the stored history result.
import { test } from "node:test";
import assert from "node:assert/strict";
import { auditLines, type AuditResult } from "./explosive-audit.ts";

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
