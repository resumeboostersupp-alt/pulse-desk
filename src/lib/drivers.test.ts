// The drivers ensemble's pure parts: bar features, frozen-fit scoring with missing features, Spearman and the
// independence clusters, the pass rule, the range-coverage bands, and the stored results file's shape. No network.
//
//   node --experimental-strip-types --test src/lib/drivers.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ENGINES,
  FEATURE_IDS,
  HORIZONS,
  barFeatures,
  chanceWith,
  clustersOf,
  coverageOk,
  fileVerdict,
  horizonVerdict,
  inHundred,
  optionsFeatures,
  quantileSorted,
  quantileVerdict,
  retN,
  scoreWith,
  siFeatures,
  sigmoid,
  spearman,
  type FrozenFit,
  type HorizonJudge,
} from "./drivers.ts";
import { driversHistory } from "./drivers-results.ts";

test("twelve engines, coins flagged, every feature belongs to one", () => {
  assert.equal(ENGINES.length, 12);
  assert.equal(new Set(ENGINES.map((e) => e.id)).size, 12);
  assert.equal(FEATURE_IDS.length, 21);
});

test("bar features: returns, 52-week high, 20-day average, relative volume", () => {
  const close = Array.from({ length: 260 }, (_, i) => 10 + i * 0.01);
  const high = close.map((c) => c * 1.01);
  const volume = close.map((_, i) => (i === 259 ? 3000 : 1000));
  const f = barFeatures({ close, high, volume }, 259);
  assert.ok(Math.abs((f.ret1 ?? 0) - (close[259] / close[258] - 1)) < 1e-12);
  assert.ok(Math.abs((f.ret20 ?? 0) - (close[259] / close[239] - 1)) < 1e-12);
  assert.ok(f.fromHigh != null && f.fromHigh < 0 && f.fromHigh > -0.02);
  assert.equal(f.above20, 1);
  assert.equal(f.up5, 0);
  assert.equal(f.rvol, 3);
  assert.equal(f.rvol2in5, 1);
  assert.ok(f.logDollarVol != null && Number.isFinite(f.logDollarVol));
  // Too little history: the long-window features are missing, not zero.
  const early = barFeatures({ close, high, volume }, 10);
  assert.equal(early.fromHigh, null);
  assert.equal(early.ret20, null);
  assert.equal(early.rvol, null);
  assert.equal(retN([0, 1], 1, 1), null);
});

test("short interest and options: a stock with no row gets the middle rank and a missing flag", () => {
  assert.deepEqual(siFeatures(null, null), { dtcRank: 0.5, siRising: 0, siMissing: 1 });
  assert.deepEqual(siFeatures(0.9, true), { dtcRank: 0.9, siRising: 1, siMissing: 0 });
  assert.deepEqual(optionsFeatures(null), { callShareRank: 0.5, optionsMissing: 1 });
  assert.deepEqual(optionsFeatures(0.2), { callShareRank: 0.2, optionsMissing: 0 });
});

test("a frozen fit fills a missing feature with the training mean and names it", () => {
  const fit: FrozenFit = { beta: [0.1, 2, -1], mean: [0, 5], sd: [1, 2], month: "2026-10", n: 100 };
  const cols = ["ret1", "ret5"] as const;
  const full = scoreWith(fit, cols, { ret1: 0.5, ret5: 7 });
  assert.ok(Math.abs(full.eta - (0.1 + 2 * 0.5 - 1 * 1)) < 1e-12);
  assert.deepEqual(full.filled, []);
  const part = scoreWith(fit, cols, { ret1: 0.5 });
  assert.ok(Math.abs(part.eta - 1.1) < 1e-12);
  assert.deepEqual(part.filled, ["ret5"]);
  assert.ok(Math.abs(chanceWith(fit, cols, {}) - sigmoid(0.1)) < 1e-12);
  assert.ok(sigmoid(-800) >= 0 && sigmoid(800) <= 1);
});

test("Spearman: monotone is 1, reversed is -1, too few pairs is null", () => {
  const a = Array.from({ length: 20 }, (_, i) => i);
  assert.ok(Math.abs((spearman(a, a.map((x) => x ** 3)) ?? 0) - 1) < 1e-12);
  assert.ok(Math.abs((spearman(a, a.map((x) => -x)) ?? 0) + 1) < 1e-12);
  assert.equal(spearman(a.slice(0, 9), a.slice(0, 9)), null);
  assert.equal(spearman(a, a.map(() => 1)), null);
  assert.ok(Math.abs((spearman([...a, null], [...a, 5]) ?? 0) - 1) < 1e-12);
});

test("clusters join by single linkage at |rho| >= 0.5, including negative correlation", () => {
  const rho: Record<string, number | null> = { "a|b": 0.6, "b|c": -0.55, "a|c": 0.2, "a|d": null, "b|d": 0.1, "c|d": 0.49 };
  const get = (x: string, y: string) => rho[`${x}|${y}`] ?? rho[`${y}|${x}`] ?? null;
  assert.deepEqual(clustersOf(["a", "b", "c", "d"], get), [["a", "b", "c"], ["d"]]);
});

const judge = (over: Partial<HorizonJudge> = {}): HorizonJudge => ({ gainBase: 0.001, gainMom: 0.001, logLossBetter: true, pBh: 0.01, earlyBase: 0.001, earlyMom: 0.001, lateBase: 0.001, lateMom: 0.001, slope: 1, months: 43, placeboPass: false, ...over });

test("the pass rule needs every part, and a passing placebo voids", () => {
  assert.equal(horizonVerdict(judge()), "passed");
  assert.equal(horizonVerdict(judge({ gainMom: -0.0001 })), "no edge");
  assert.equal(horizonVerdict(judge({ logLossBetter: false })), "no edge");
  assert.equal(horizonVerdict(judge({ pBh: 0.06 })), "no edge");
  assert.equal(horizonVerdict(judge({ lateBase: 0 })), "no edge");
  assert.equal(horizonVerdict(judge({ slope: 1.3 })), "no edge");
  assert.equal(horizonVerdict(judge({ slope: 0.79 })), "no edge");
  assert.equal(horizonVerdict(judge({ months: 23 })), "too few to tell");
  assert.equal(horizonVerdict(judge({ placeboPass: true })), "void");
  assert.equal(fileVerdict(["passed", "passed"]), "passed");
  assert.equal(fileVerdict(["passed", "no edge"]), "passed in part");
  assert.equal(fileVerdict(["no edge", "void"]), "no edge");
  assert.equal(fileVerdict(["void", "void"]), "void");
  assert.equal(fileVerdict([]), "too few to tell");
});

test("range coverage bands: 76-84 inside, tails 7-13, median 45-55, in all and both halves", () => {
  const ok = { n: 100, inside: 0.8, below10: 0.1, above90: 0.1, belowMedian: 0.5 };
  assert.equal(coverageOk(ok), true);
  assert.equal(coverageOk({ ...ok, inside: 0.75 }), false);
  assert.equal(coverageOk({ ...ok, above90: 0.131 }), false);
  assert.equal(coverageOk({ ...ok, belowMedian: 0.44 }), false);
  assert.equal(coverageOk({ ...ok, n: 0 }), false);
  assert.equal(quantileVerdict(ok, ok, ok, 43), "calibrated");
  assert.equal(quantileVerdict(ok, ok, { ...ok, inside: 0.75 }, 43), "not calibrated");
  assert.equal(quantileVerdict(ok, ok, ok, 10), "too few to tell");
  assert.equal(quantileSorted([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantileSorted([], 0.5), null);
  assert.equal(inHundred(0.486), "49 in 100");
  assert.equal(inHundred(null), "–");
});

test("the stored results file: scored, one result per horizon, verdicts follow the rule's words", () => {
  const h = driversHistory;
  assert.equal(h.registerId, "2026-12-07-drivers-ensemble-history");
  assert.equal(h.status, "scored");
  assert.deepEqual(h.horizons.map((r) => r.h), [...HORIZONS]);
  for (const r of h.horizons) {
    assert.ok(["passed", "no edge", "too few to tell", "void"].includes(r.verdict));
    assert.ok((r.baseRate ?? 0) > 0 && (r.baseRate ?? 1) < 1);
    if (r.verdict === "passed") assert.ok(r.fit, "a passing horizon carries the fit the page quotes");
  }
  assert.equal(h.verdict, fileVerdict(h.horizons.map((r) => r.verdict)));
  assert.ok(h.clusters.flat().length === FEATURE_IDS.length, "every feature sits in exactly one cluster");
});
