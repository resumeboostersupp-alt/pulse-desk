import { test } from "node:test";
import assert from "node:assert/strict";
import * as W from "./wl-model.ts";
import { rateAll, RATING_CODE } from "./ratings.server.ts";
import type { WlResults } from "./wl-results-type.ts";

const walk = (n: number, seed: number, drift = 0) => {
  const R = W.rng(seed);
  const c: number[] = [];
  let x = 20;
  for (let i = 0; i < n; i++) {
    x *= Math.exp(drift + 0.02 * (R() - 0.5));
    c.push(x);
  }
  return c;
};

test("featureRow reads exactly the 253-close window and nothing else", () => {
  const c = walk(W.WINDOW, 1), spy = walk(W.WINDOW, 2);
  const f = W.featureRow(c, spy)!;
  assert.equal(f.length, W.P);
  assert.ok([...f].every((x) => Number.isFinite(x)), "every input is a number on a clean window");
  assert.equal(W.featureRow(c.slice(1), spy.slice(1)), null, "a short window is not read");
  const bad = [...c];
  bad[100] = 0;
  assert.equal(W.featureRow(bad, spy), null, "a missing close voids the row");
  // rev5 is close[t]/close[t-5] - 1.
  assert.ok(Math.abs(f[W.FEATURES.indexOf("rev5")] - (c[252] / c[247] - 1)) < 1e-12);
  assert.ok(Math.abs(f[W.FEATURES.indexOf("mom12_1")] - (c[231] / c[0] - 1)) < 1e-12);
});

test("rankScale: -0.5..0.5, ties share the mean rank, missing reads 0", () => {
  assert.deepEqual([...W.rankScale([3, 1, 2])], [0.5, -0.5, 0]);
  assert.deepEqual([...W.rankScale([1, 1, 5, NaN])], [-0.25, -0.25, 0.5, 0]);
});

test("logistic fit finds a planted direction; isotonic calibration is monotone and matches rates", () => {
  const R = W.rng(3);
  const X: Float64Array[] = [], y: number[] = [], r: number[][] = [];
  for (let i = 0; i < 4000; i++) {
    const row = Array.from({ length: W.P }, () => R() - 0.5);
    r.push(row);
    X.push(W.logitDesign(row));
    y.push(R() < 0.5 + 0.6 * row[0] ? 1 : 0);
  }
  const m = W.fitLogit(X, y);
  assert.ok(m.beta[1] > 1, `beta on the planted input ${m.beta[1]}`);
  const s = r.map((row) => W.scoreOf(m, row));
  const iso = W.fitIsotonic(s, y);
  for (let i = 1; i < iso.p.length; i++) assert.ok(iso.p[i] > iso.p[i - 1]);
  assert.ok(W.auc(s, y) > 0.65);
  const g = W.fitGbt(r, y, { trees: 20, depth: 2, lr: 0.1, bins: 16, minLeaf: 50 });
  assert.ok(W.auc(r.map((row) => W.scoreOf(g, row)), y) > 0.6);
  const k = W.fitRank(r, y);
  assert.ok(k.w[0] > 0.3);
});

test("chooseCuts: buy cuts never under the base rate, sell cuts never over it, and need enough names", () => {
  const R = W.rng(5);
  const p: number[] = [], win: number[] = [], lose: number[] = [];
  for (let i = 0; i < 6000; i++) {
    const q = 0.3 + 0.4 * R();
    p.push(q);
    const u = R();
    win.push(u < q ? 1 : 0);
    lose.push(u > q + 0.05 ? 1 : 0);
  }
  const cuts = W.chooseCuts(p, win, lose);
  const base = win.reduce((a, b) => a + b, 0) / win.length;
  assert.ok(cuts.buy != null && cuts.buy >= base);
  assert.ok(cuts.sell != null && cuts.sell <= base);
  assert.ok(cuts.strongBuy == null || cuts.strongBuy > cuts.buy!);
  const none = W.chooseCuts(p.slice(0, 200), win.slice(0, 200), lose.slice(0, 200));
  assert.deepEqual(none, { buy: null, strongBuy: null, sell: null, strongSell: null }, "under 300 names: no call at all");
});

const band = (rating: W.Rating, heldUp: boolean, failsIn: W.Regime[] = []): W.BandRecord => ({ rating, n: 1000, dates: 50, from: "2025-01-01", to: "2026-10-01", hit: 0.6, meanAfterCosts: 0.01, t: 2.5, heldUp, byYear: [], byRegime: [], failsIn });

test("shownRating abstains to HOLD unless the band held up and holds in today's market", () => {
  const cuts: W.Cuts = { strongBuy: 0.6, buy: 0.55, sell: 0.4, strongSell: 0.35 };
  const bands = [band("STRONG BUY", true), band("BUY", false), band("SELL", true, ["down market"]), band("STRONG SELL", true)];
  assert.deepEqual(W.shownRating(0.62, cuts, bands, ["up market", "calm"]), { rating: "STRONG BUY", heldBack: null, why: null });
  assert.equal(W.shownRating(0.56, cuts, bands, []).rating, "HOLD");
  assert.equal(W.shownRating(0.56, cuts, bands, []).heldBack, "BUY");
  assert.equal(W.shownRating(0.38, cuts, bands, ["up market"]).rating, "SELL");
  assert.equal(W.shownRating(0.38, cuts, bands, ["down market"]).rating, "HOLD");
  assert.equal(W.shownRating(0.5, cuts, bands, []).heldBack, null);
  assert.equal(W.shownRating(0.3, { strongBuy: null, buy: null, sell: null, strongSell: null }, bands, []).rating, "HOLD");
});

test("agreement: confirmed only with a passing tested rule's BUY", () => {
  assert.equal(W.agreement("BUY", true), "confirmed");
  assert.equal(W.agreement("STRONG SELL", true), "mixed");
  assert.equal(W.agreement("HOLD", true), null);
  assert.equal(W.agreement("BUY", false), null);
});

test("Newey-West t and AUC on known inputs", () => {
  const nw = W.neweyWest([1, 1, 1, 1], 1);
  assert.equal(nw.mean, 1);
  assert.equal(W.auc([1, 2, 3, 4], [0, 0, 1, 1]), 1);
  assert.equal(W.auc([1, 2, 3, 4], [1, 1, 0, 0]), 0);
  assert.ok(W.pUpper(1.96) > 0.024 && W.pUpper(1.96) < 0.026);
});

test("rateAll rates only stocks with a full window on the day, with the model's cuts and abstention", () => {
  const n = W.WINDOW + 10;
  const days: string[] = [];
  let t = Date.parse("2025-01-01T00:00:00Z");
  for (let i = 0; i < n; i++) {
    days.push(new Date(t).toISOString().slice(0, 10));
    t += 86_400_000;
  }
  const series = new Map<string, { d: string[]; c: number[] }>();
  for (let j = 0; j < 40; j++) series.set(`S${j}`, { d: days, c: walk(n, 10 + j, (j - 20) * 0.0005) });
  series.set("SHORT", { d: days.slice(0, 100), c: walk(100, 99) });
  const spy = { d: days, c: walk(n, 4) };
  // A one-input rank model: the stock's 12-1 momentum rank, calibrated so higher rank = higher chance.
  const w = W.FEATURES.map((f) => (f === "mom12_1" ? 1 : 0));
  const iso: W.Isotonic = { x: [-0.3, 0, 0.3, 0.5], p: [0.3, 0.45, 0.55, 0.7], n: 100 };
  const h = { h: 20, cuts: { strongBuy: 0.7, buy: 0.55, sell: 0.3, strongSell: null }, report: { bands: [band("STRONG BUY", true), band("BUY", true), band("SELL", false)] }, final: { through: "2024-12-01", champion: { family: "rank", members: [{ model: { kind: "rank", w }, iso }] } } };
  const results = { version: "wl-1", smoke: false, horizons: [h] } as unknown as WlResults;
  const v = rateAll(results, series, spy, days[n - 1]);
  assert.equal(v.rated, 40);
  assert.ok(!("SHORT" in v.rows));
  assert.ok(v.counts["STRONG BUY"] > 0 && v.counts.BUY > 0);
  assert.equal(v.counts.SELL, 0, "SELL did not hold up: held back to HOLD");
  assert.ok(v.heldBack > 0);
  const top = Object.entries(v.rows).sort((a, b) => b[1][0] - a[1][0])[0];
  assert.equal(top[1][1], RATING_CODE["STRONG BUY"]);
});

test("forward grading: arms by raw call, costs charged, SPY required; judgement waits for enough sessions", async () => {
  const { gradeWlSession, judgeWl } = await import("./wl-forward.ts");
  const rows: Array<[string, number, number, number, number]> = [["A", 0.7, 2, 2, 10], ["B", 0.3, -1, 0, 10], ["C", 0.5, 0, 0, 3]];
  const closes = new Map<string, [number | null, number | null]>([["SPY", [100, 101]], ["A", [10, 11]], ["B", [10, 9]], ["C", [3, null]]]);
  const o = gradeWlSession("2026-12-15", rows, closes)!;
  assert.equal(o.buy.n, 1);
  assert.ok(Math.abs(o.buy.mean! - (0.1 - 0.01 - 0.005)) < 1e-12);
  assert.ok(Math.abs(o.sell.mean! - (0.01 + 0.1 - 0.005)) < 1e-12);
  assert.equal(o.unlabelled, 1);
  assert.equal(gradeWlSession("2026-12-15", rows, new Map()), null);
  const j = judgeWl([o, o, o], "2027-06-30");
  assert.equal(j.arms.buy.verdict, "too few to tell");
  // learn8: every rated stock's result on both sides is kept beside the arms, and the judgement does not read it
  assert.equal(o.base!.buy.n, 2);
  assert.equal(o.base!.buy.hit, 0.5);
  assert.equal(o.base!.sell.hit, 0.5);
  const { base: _, ...bare } = o;
  assert.deepEqual(judgeWl([bare, bare, bare], "2027-06-30"), j);
});

test("tested-rules interface: the model counts in the verdict only after its forward ARM BUY passed", async () => {
  const { wlRuleRecord } = await import("../signals/tested-rules.server.ts");
  const { recordPasses } = await import("../signals/asset-signal.ts");
  assert.equal(wlRuleRecord(null, "x"), null);
  assert.equal(wlRuleRecord({ judgedOn: "2027-03-01", arms: { buy: { verdict: "did not pass", names: 900, sessions: 60, mean: 0 } } }, "x"), null);
  const r = wlRuleRecord({ judgedOn: "2027-03-01", arms: { buy: { verdict: "passed", names: 900, sessions: 60, mean: 0.004 } } }, "x")!;
  assert.ok(recordPasses(r));
});

test("dataaudit10 O3 and O7: halts are bookkeeping; the leaderboard reads weather, squeeze-v2 and learn1 live rows", async () => {
  const { RECORD_ONLY_KINDS } = await import("../call-scorecard.ts");
  assert.ok(RECORD_ONLY_KINDS.has("halt"));
  const L = await import("../leaderboard.ts");
  const rows = Object.values(L as Record<string, unknown>).find((v) => Array.isArray(v) && v.some((x: { id?: string }) => x?.id === "weather-corrected")) as unknown as Array<{ id: string; kinds: string[] }>;
  assert.deepEqual(rows.find((x) => x.id === "weather-corrected")!.kinds, [], "tests1: weather-fwd holds the official forecasts, not our correction");
  assert.deepEqual(rows.find((x) => x.id === "squeeze-v2")!.kinds, ["squeeze-v2-day"]);
  assert.deepEqual(rows.find((x) => x.id === "learn1-wl")!.kinds, ["learn1-wl-day"]);
});
