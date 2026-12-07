// The shared evaluation harness, checked on synthetic data whose answers are known in advance.
import test from "node:test";
import assert from "node:assert/strict";
import {
  baseRateModel,
  brier,
  calibrationBuckets,
  calibrationSlope,
  evaluateProbabilities,
  evaluateRanking,
  logisticModel,
  logLoss,
  multipleTesting,
  neweyWest,
  nonOverlapping,
  percentileRanks,
  pointInTime,
  pTwo,
  rankAverageModel,
  walkForward,
  walkForwardSplits,
  type EvalRow,
} from "./model-eval.ts";

/** mulberry32: a fixed, seeded random source. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Daily rows for `syms` symbols over `days` days from 2020-01-01; feature x, outcome built by `make`. */
function panel(days: number, syms: number, seed: number, make: (x: number, r: () => number) => { ret: number; y: 0 | 1 }, horizon = 5): EvalRow[] {
  const r = rng(seed);
  const rows: EvalRow[] = [];
  for (let d = 0; d < days; d++) {
    const day = addDays("2020-01-01", d);
    for (let s = 0; s < syms; s++) {
      const x = gauss(r);
      const o = make(x, r);
      rows.push({ day, symbol: `S${s}`, features: { x, noise: gauss(r) }, exitDay: addDays(day, horizon), ret: o.ret, y: o.y });
    }
  }
  return rows;
}

test("Brier and log loss of a constant 50% are 0.25 and ln 2", () => {
  assert.equal(brier(0.5, 1), 0.25);
  assert.equal(brier(0.5, 0), 0.25);
  assert.ok(Math.abs(logLoss(0.5, 1) - Math.log(2)) < 1e-12);
  assert.ok(Math.abs(logLoss(0.5, 0) - Math.log(2)) < 1e-12);
});

test("Newey-West with lag 0 is the plain t", () => {
  const xs = [0.1, -0.2, 0.3, 0.05, 0.2, -0.1];
  const n = xs.length;
  const m = xs.reduce((a, x) => a + x, 0) / n;
  const sd = Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (n - 1));
  const t = neweyWest(xs, 0);
  assert.ok(Math.abs((t.t as number) - m / (sd / Math.sqrt(n))) < 1e-12);
});

test("Newey-West corrects overlapping returns: plain t is too big by about sqrt(h), NW is not", () => {
  // Over many runs of iid daily returns with no edge, overlapping 10-day sums give |t| > 2 far too often with the
  // plain t, and close to the 5% it should with Newey-West at lag h - 1.
  const h = 10;
  let plainOver = 0;
  let nwOver = 0;
  const runs = 400;
  for (let k = 0; k < runs; k++) {
    const r = rng(1000 + k);
    const d = Array.from({ length: 1000 + h }, () => gauss(r));
    const sums = Array.from({ length: 1000 }, (_, i) => d.slice(i, i + h).reduce((a, x) => a + x, 0));
    if (Math.abs(neweyWest(sums, 0).t as number) > 2) plainOver++;
    if (Math.abs(neweyWest(sums, h - 1).t as number) > 2) nwOver++;
  }
  assert.ok(plainOver / runs > 0.3, `plain t over 2 in ${plainOver}/${runs}`);
  // Bartlett weights at lag h - 1 still run a little hot in finite samples (about 12%), far below the plain t.
  assert.ok(nwOver / runs < 0.16, `Newey-West t over 2 in ${nwOver}/${runs}`);
  // And the non-overlapping sample is the other honest choice.
  assert.deepEqual(nonOverlapping([0, 1, 2, 3, 4, 5, 6], 3), [0, 3, 6]);
});

test("percentile ranks: ties share their rank, nulls stay null", () => {
  assert.deepEqual(percentileRanks([3, 1, null, 3, 2]), [0.8333333333333334, 0, null, 0.8333333333333334, 0.3333333333333333]);
  assert.deepEqual(percentileRanks([5]), [0.5]);
});

test("point in time: a feature published after the decision day is nulled", () => {
  const rows: EvalRow[] = [
    { day: "2024-03-01", symbol: "A", features: { rev: 1, px: 2 }, publishedAt: { rev: "2024-03-05", px: "2024-03-01T21:00:00Z" }, exitDay: "2024-03-08" },
    { day: "2024-03-06", symbol: "A", features: { rev: 1 }, publishedAt: "2024-03-05", exitDay: "2024-03-13" },
  ];
  const out = pointInTime(rows);
  assert.equal(out.nulled, 1);
  assert.equal(out.rows[0].features.rev, null);
  assert.equal(out.rows[0].features.px, 2);
  assert.equal(out.rows[1].features.rev, 1);
});

test("walk-forward splits purge open outcomes and embargo the days before a block", () => {
  const rows = panel(200, 3, 1, () => ({ ret: 0, y: 0 }), 20);
  const splits = walkForwardSplits(rows, { minTrainBlocks: 3, embargoDays: 5 });
  assert.ok(splits.length > 0);
  for (const s of splits) {
    for (const i of s.train) {
      assert.ok(rows[i].exitDay < s.start, "a training outcome reaches the test block");
      assert.ok(rows[i].day < s.start);
      assert.ok(rows[i].day < addDays(s.start, -5), "an embargoed row trained");
    }
    for (const i of s.test) assert.equal(rows[i].day.slice(0, 7), s.key);
    assert.ok(s.purged > 0, "20-day outcomes at a month end must be purged");
  }
  // First test block needs 3 earlier months with rows.
  assert.equal(splits[0].key, "2020-04");
});

test("logistic model recovers a planted slope; base rate model gives the training share", () => {
  // P(y=1) = sigmoid(-1 + 1.5 x), x standard normal (so standardising changes nothing much).
  const rows = panel(120, 60, 2, (x, r) => {
    const p = 1 / (1 + Math.exp(-(-1 + 1.5 * x)));
    return { ret: 0, y: r() < p ? 1 : 0 };
  });
  const fit = logisticModel(["x"], { l2: 0.001 }).fit(rows, rows.map((_, i) => i)) as unknown as { beta: number[]; sd: number[]; mu: number[] };
  const slope = fit.beta[1] / fit.sd[0];
  assert.ok(Math.abs(slope - 1.5) < 0.08, `slope ${slope}`);
  const base = baseRateModel().fit(rows, [0, 1, 2, 3])!;
  const share = [0, 1, 2, 3].reduce((a, i) => a + (rows[i].y as number), 0) / 4;
  assert.equal(base(rows[0], 0), share);
});

test("a planted probability signal passes against the base rate; pure noise does not", () => {
  const make = (x: number, r: () => number) => {
    const p = 1 / (1 + Math.exp(-(-0.5 + 0.8 * x)));
    return { ret: 0, y: (r() < p ? 1 : 0) as 0 | 1 };
  };
  const rows = panel(500, 40, 3, make);
  const splits = walkForwardSplits(rows, { minTrainBlocks: 3 });
  const base = walkForward(rows, baseRateModel(), splits);
  const real = walkForward(rows, logisticModel(["x"]), splits);
  const noise = walkForward(rows, logisticModel(["noise"]), splits);
  const good = evaluateProbabilities(rows, real, base);
  const bad = evaluateProbabilities(rows, noise, base);
  assert.ok((good.gain.t as number) > 5, `planted t ${good.gain.t}`);
  assert.ok((good.gain.mean as number) > 0);
  assert.ok((good.early.mean as number) > 0 && (good.late.mean as number) > 0);
  assert.ok(Math.abs((good.calibration.slope as number) - 1) < 0.1, `slope ${good.calibration.slope}`);
  assert.ok((bad.gain.mean as number) < 0.0005, `noise gain ${bad.gain.mean}`);
  assert.ok(Math.abs(bad.gain.t as number) < 3);
  assert.equal(good.buckets.length, 10);
});

test("calibration buckets of honest probabilities match what happened", () => {
  const r = rng(4);
  const ps: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < 100000; i++) {
    const p = r();
    ps.push(p);
    ys.push(r() < p ? 1 : 0);
  }
  for (const b of calibrationBuckets(ps, ys, 10)) assert.ok(Math.abs((b.rate as number) - (b.meanP as number)) < 0.015, JSON.stringify(b));
  const c = calibrationSlope(ps, ys);
  assert.ok(Math.abs((c.slope as number) - 1) < 0.05 && Math.abs(c.intercept as number) < 0.05, JSON.stringify(c));
  // Overconfident: said 0.9 / 0.1 when the truth was 0.7 / 0.3 -> slope well below 1.
  const said = ps.map((p) => (p > 0.5 ? 0.9 : 0.1));
  const truth = ps.map((p, i) => (r() < (p > 0.5 ? 0.7 : 0.3) ? 1 : 0) + 0 * i);
  assert.ok((calibrationSlope(said, truth).slope as number) < 0.5);
});

test("ranking: cost comes off exactly, a planted score beats the day mean, a random one does not", () => {
  const rows = panel(300, 50, 5, (x, r) => ({ ret: 0.002 * x + 0.02 * gauss(r), y: 0 }));
  const planted = rows.map((r) => r.features.x as number);
  const random = rows.map((r) => r.features.noise as number);
  const free = evaluateRanking(rows, planted, { topK: 10, cost: 0 });
  const costly = evaluateRanking(rows, planted, { topK: 10, cost: 0.005 });
  assert.ok(Math.abs((free.excess.mean as number) - (costly.excess.mean as number) - 0.005) < 1e-12);
  assert.ok((free.excess.t as number) > 4, `planted t ${free.excess.t}`);
  assert.ok((free.hitRate as number) > (free.baseRate as number));
  const rnd = evaluateRanking(rows, random, { topK: 10, cost: 0 });
  assert.ok(Math.abs(rnd.excess.t as number) < 3, `random t ${rnd.excess.t}`);
  // After a 0.5% round trip a random pick beats the day mean far less than half the time.
  const rndCost = evaluateRanking(rows, random, { topK: 10 });
  assert.ok((rndCost.baseRate as number) < 0.45);
  // A benchmark column is used when asked.
  const withBench = rows.map((r) => ({ ...r, bench: 1 }));
  assert.ok((evaluateRanking(withBench, planted, { topK: 10, benchmark: "bench" }).excess.mean as number) < -0.9);
});

test("rank average needs no fitting and ranks within the day", () => {
  const rows: EvalRow[] = ["A", "B", "C"].map((s, k) => ({ day: "2024-01-02", symbol: s, features: { a: k, b: -k }, exitDay: "2024-01-09" }));
  const f = rankAverageModel(["a", "b"], [1, -1]).fit(rows, [])!;
  assert.deepEqual(rows.map((r, i) => f(r, i)), [0, 0.5, 1]);
});

test("multiple testing: Bonferroni bar and the lucky best t", () => {
  const one = multipleTesting(1);
  assert.ok(Math.abs(one.tNeeded - 1.96) < 0.01);
  const twenty = multipleTesting(20);
  assert.ok(Math.abs(twenty.bonferroniAlpha - 0.0025) < 1e-12);
  assert.ok(Math.abs(twenty.tNeeded - 3.023) < 0.01, `${twenty.tNeeded}`);
  assert.ok(Math.abs(twenty.luckyBestT - Math.sqrt(2 * Math.log(20))) < 1e-12);
  assert.ok(Math.abs((pTwo(1.96) as number) - 0.05) < 0.001);
});
