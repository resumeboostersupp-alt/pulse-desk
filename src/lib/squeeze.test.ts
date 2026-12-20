// The squeeze engine's pure parts: the score and stage weights, the bands, the labels, the chart features, the
// walk-forward statistics, the pass rule, what a panel may show, and the forward record's arithmetic. No network.
//
//   node --experimental-strip-types --test src/lib/squeeze.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NO_INPUTS,
  STAGE_WEIGHTS,
  above20At,
  bandA,
  bandB,
  bh,
  brier,
  calibration,
  evidenceOf,
  fileVerdict,
  fitLogistic,
  groupXY,
  labelsFrom,
  mfeMae,
  missingParts,
  mulberry32,
  painScenarios,
  pairVerdict,
  percentileRanks,
  readingsFor,
  reached,
  rvol2Within5,
  scoredOf,
  setupScore,
  sigmoid,
  sortSqueeze,
  squeezeRow,
  stagePoints,
  stagesOf,
  up5At,
  watchSession,
  watchTally,
  type LiveFacts,
  type PairJudge,
  type SetupInputs,
  type SqueezeHistory,
  type WatchDay,
  type WatchOutcome,
} from "./squeeze.ts";
import { squeezeHistory } from "./squeeze-results.ts";

const full: SetupInputs = { ...NO_INPUTS, dtcRank: 0.9, siRising: true, above20: true, rvol2: true, catalyst: false, up5: false };

test("the setup score adds the parts, missing parts score 0 and are listed", () => {
  assert.equal(setupScore(full), 3.9);
  assert.equal(setupScore(NO_INPUTS), 0);
  assert.deepEqual(missingParts(full), ["short interest as a share of float (rank)"]);
  assert.equal(missingParts(NO_INPUTS).length, 6);
  assert.equal(scoredOf(full), true);
  assert.equal(scoredOf({ ...full, above20: null }), false);
});

test("the stage weights are 100 points and history can reach 60 of them", () => {
  const total = Object.values(STAGE_WEIGHTS).reduce((a, s) => a + Object.values(s).reduce((x, y) => x + y, 0), 0);
  assert.equal(total, 100);
  const all: SetupInputs = { siFloatRank: 1, dtcRank: 1, siRising: true, above20: true, rvol2: true, catalyst: true, up5: true, borrowHot: true, util80: true, optionsHot: true };
  assert.equal(stagePoints(all).total, 100);
  const hist: SetupInputs = { ...all, siFloatRank: null, borrowHot: null, util80: null, optionsHot: null };
  assert.equal(stagePoints(hist).total, 60);
  assert.equal(stagePoints(hist).reachable, 60);
  assert.equal(stagePoints(full).byStage.supply.points, 9);
});

test("bands are fixed as registered", () => {
  assert.equal(bandA(1.49), "low");
  assert.equal(bandA(1.5), "mid");
  assert.equal(bandA(2.5), "high");
  assert.equal(bandA(3.5), "top");
  assert.equal(bandA(null), null);
  assert.equal(bandB(19.9), "b0");
  assert.equal(bandB(20), "b20");
  assert.equal(bandB(40), "b40");
});

test("labels read closes only, up and down, and need the whole window", () => {
  const c = [10, 10.5, 11, 10, 8.9, 10];
  assert.equal(reached(c, 0, 5, 0.1), true);
  assert.equal(reached(c, 0, 5, -0.1), true);
  assert.equal(reached(c, 0, 2, -0.1), false);
  assert.equal(reached(c, 1, 5, 0.1), null);
  const l = labelsFrom(Array.from({ length: 25 }, (_, i) => 10 + i), 0);
  assert.deepEqual(l, { UP10_5: true, UP25_10: true, UP50_20: true, DOWN10_5: false });
  assert.deepEqual(mfeMae([10, 12, 8, 11], 0, 3), { mfe: 0.19999999999999996, mae: -0.19999999999999996 });
});

test("chart features: 20-session average, 2x volume within 5 sessions, up 10% in 5", () => {
  const closes = Array.from({ length: 30 }, (_, i) => (i < 29 ? 10 : 12));
  assert.equal(above20At(closes, 29), true);
  assert.equal(above20At(closes, 10), null);
  const vol = Array.from({ length: 60 }, () => 100);
  assert.equal(rvol2Within5(vol, 59), false);
  vol[57] = 250;
  assert.equal(rvol2Within5(vol, 59), true);
  assert.equal(rvol2Within5(vol, 40), null);
  assert.equal(up5At([10, 10, 10, 10, 10, 11], 5), true);
  assert.equal(up5At([10, 10, 10, 10, 10, 10.9], 5), false);
});

test("percentile ranks average ties and skip missing values", () => {
  assert.deepEqual(percentileRanks([1, 2, 2, 3]), [0, 0.5, 0.5, 1]);
  assert.deepEqual(percentileRanks([5, null, 7]), [0, null, 1]);
  assert.deepEqual(percentileRanks([4]), [0.5]);
});

test("the logistic fit recovers known coefficients and calibration reads 1 on calibrated data", () => {
  const rnd = mulberry32(7);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < 40000; i++) {
    const x = Math.floor(rnd() * 6);
    xs.push(x);
    ys.push(rnd() < sigmoid(-3 + 0.4 * x) ? 1 : 0);
  }
  const f = fitLogistic(groupXY(xs, ys));
  assert.ok(Math.abs(f.a + 3) < 0.15, `a ${f.a}`);
  assert.ok(Math.abs(f.b - 0.4) < 0.05, `b ${f.b}`);
  const ps = xs.map((x) => sigmoid(-3 + 0.4 * x));
  const c = calibration(ps, ys);
  assert.ok(Math.abs(c.slope - 1) < 0.15, `slope ${c.slope}`);
  assert.equal(brier(0.25, 1), 0.5625);
});

test("Benjamini-Hochberg adjusts and keeps nulls", () => {
  const adj = bh([0.01, 0.04, null, 0.03]);
  assert.equal(adj[2], null);
  assert.ok(Math.abs((adj[0] as number) - 0.03) < 1e-12);
  assert.ok(Math.abs((adj[1] as number) - 0.04) < 1e-12);
});

test("the pass rule needs every part, the placebo voids, and too few months tell nothing", () => {
  const ok: PairJudge = { gainBase: 1e-4, gainDtc: 1e-4, pBh: 0.01, earlyBase: 1e-4, earlyDtc: 1e-4, lateBase: 1e-4, lateDtc: 1e-4, slope: 1, months: 40, placeboPass: false };
  assert.equal(pairVerdict(ok), "passed");
  assert.equal(pairVerdict({ ...ok, slope: 0.5 }), "did not pass");
  assert.equal(pairVerdict({ ...ok, lateDtc: -1e-6 }), "did not pass");
  assert.equal(pairVerdict({ ...ok, pBh: 0.06 }), "did not pass");
  assert.equal(pairVerdict({ ...ok, placeboPass: true }), "void");
  assert.equal(pairVerdict({ ...ok, months: 23 }), "too few to tell");
  assert.equal(fileVerdict(["passed", "passed"]), "passed");
  assert.equal(fileVerdict(["passed", "did not pass"]), "passed in part");
  assert.equal(fileVerdict(["did not pass", "void"]), "did not pass");
});

test("a panel shows a probability only for an ARM A pair that passed, else the band's history", () => {
  const h: Pick<SqueezeHistory, "pairs" | "bands"> = {
    pairs: [
      { arm: "A", target: "UP25_10", verdict: "passed", lastFit: { month: "2026-10", a: -4, b: 0.3 } },
      { arm: "A", target: "UP10_5", verdict: "did not pass", lastFit: { month: "2026-10", a: -2, b: 0.1 } },
      { arm: "B", target: "UP50_20", verdict: "passed", lastFit: { month: "2026-10", a: -5, b: 0.03 } },
    ] as SqueezeHistory["pairs"],
    bands: [{ arm: "A", band: "high", rates: [0.09, 0.04, 0.02, 0.08] }] as SqueezeHistory["bands"],
  };
  const r = readingsFor(3, h);
  const by = Object.fromEntries(r.map((x) => [x.target, x]));
  assert.equal(by.UP25_10.kind, "forecast");
  assert.ok(Math.abs((by.UP25_10.p as number) - sigmoid(-4 + 0.9)) < 1e-12);
  assert.equal(by.UP10_5.kind, "history");
  assert.equal(by.UP10_5.p, 0.09);
  assert.equal(by.UP50_20.kind, "history", "ARM B never gives a live probability");
  assert.equal(by.DOWN10_5.p, 0.08);
});

test("the generated results file carries what the panels read", () => {
  assert.equal(squeezeHistory.registerId, "2026-12-07-squeeze-setup-history");
  assert.equal(squeezeHistory.pairs.length, 8);
  for (const p of squeezeHistory.pairs) if (p.verdict === "passed") assert.ok(p.lastFit, `${p.arm} ${p.target} passed without a fit`);
  assert.equal(squeezeHistory.bands.filter((b) => b.arm === "A").length, 4);
});

const facts = (over: Partial<LiveFacts> = {}): LiveFacts => ({
  symbol: "AAA",
  si: { shares: 2_000_000, previous: 1_500_000, change: 1 / 3, daysToCover: 7.2, settlement: "2026-11-28", firstSeen: "2026-12-05T00:00:00.000Z" },
  sharesOut: { value: 10_000_000, asOf: "2026-09-30" },
  shortVolShare: null,
  close: 4,
  closeDay: "2026-12-07",
  inputs: { ...full, catalyst: true },
  nextCatalyst: { date: "2026-12-10", what: "earnings (confirmed)" },
  dilution: { growth: 0.3, offerings365: 2 },
  options: null,
  ...over,
});

test("stages, evidence and the row read the data, and missing data is listed, never filled", () => {
  const st = stagesOf(facts());
  assert.deepEqual(st.map((s) => s.on), [true, true, true, true, false]);
  const ev = evidenceOf(facts(), "2026-12-07");
  assert.ok(ev.for.some((x) => x.includes("7.2 days to cover")));
  assert.ok(ev.against.some((x) => x.includes("offering")));
  assert.ok(ev.missing.some((x) => x.startsWith("Borrow fee")));
  const row = squeezeRow(facts(), "AAA Corp");
  assert.equal(row.siPctOut, 0.2);
  assert.equal(row.watch, true);
  assert.equal(row.score, 4.9);
  const noChart = squeezeRow(facts({ inputs: { ...full, above20: null, rvol2: null } }), null);
  assert.equal(noChart.score, null);
  assert.equal(noChart.watch, false);
  assert.deepEqual(sortSqueeze([noChart, row], "score").map((r) => r.score), [4.9, null]);
});

test("pain scenarios are VWAPs against the close", () => {
  const days = Array.from({ length: 100 }, () => ({ close: 5, volume: 100 }));
  const p = painScenarios(days, 4);
  assert.equal(p[0].vwap, 5);
  assert.ok(Math.abs(p[2].shortsPnL! - 0.2) < 1e-12, "a short opened at 5 with the stock at 4 is up 20% (1 − 4/5), not 25%");
  assert.equal(painScenarios(days.slice(0, 30), 4)[1].vwap, null);
});

test("the forward record: a session counts with 3 watch and 20 other graded stocks; the tally fills in", () => {
  const scored: WatchDay["scored"] = [];
  const labels: WatchOutcome["labels"] = {};
  for (let i = 0; i < 25; i++) {
    const s = `S${i}`;
    const w = i < 4 ? 1 : 0;
    scored.push([s, w ? 3 : 1, w as 0 | 1, 5]);
    labels[s] = [w && i < 2 ? 1 : 0, 0, 0, i === 10 ? 1 : 0];
  }
  const rec: WatchDay = { day: "2026-12-07", version: "squeeze-v1", writtenAt: "2026-12-07T22:00:00Z", scored, notScored: {} };
  const out: WatchOutcome = { gradedAt: "2027-01-07T22:00:00Z", labels, missing: 0 };
  const s = watchSession(rec, out);
  assert.equal(s.counts, true);
  assert.equal(s.diffs[0], 0.5);
  assert.ok(Math.abs((s.diffs[3] as number) + 1 / 21) < 1e-12);
  const thin = watchSession({ ...rec, scored: scored.slice(0, 10) }, out);
  assert.equal(thin.counts, false);
  const t = watchTally([{ rec, out }, { rec: { ...rec, day: "2026-12-08" }, out: null }], "2026-12-30");
  assert.equal(t.verdict, "COLLECTING");
  assert.equal(t.written, 2);
  assert.equal(t.graded, 1);
  assert.equal(t.watchStockSessions, 4);
  assert.equal(watchTally([{ rec, out }], "2027-12-31", false).verdict, "TOO FEW TO TELL");
});

test("tabs17: a filed share count the short position dwarfs is not shown, nor the short share of it", () => {
  // FBYD on 2026-12-20: 2.7 million shares short against a cover-page count of 10 shares read "26529560.0%".
  const bad = squeezeRow(facts({ si: { shares: 2_652_956, previous: 2_040_000, change: 0.3, daysToCover: 11.3, settlement: "2026-11-30", firstSeen: "2026-12-09T00:00:00.000Z" }, sharesOut: { value: 10, asOf: "2026-11-14" } }), "FBYD");
  assert.equal(bad.siPctOut, null);
  assert.equal(bad.sharesOut, null);
  // Short interest above the count happens (rarely): up to twice the count is shown.
  const heavy = squeezeRow(facts({ si: { shares: 14_000_000, previous: 12_000_000, change: 1 / 6, daysToCover: 3, settlement: "2026-11-30", firstSeen: "2026-12-09T00:00:00.000Z" } }), "GME");
  assert.equal(heavy.siPctOut, 1.4);
  assert.equal(squeezeRow(facts(), "AAA").siPctOut, 0.2);
});
