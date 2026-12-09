import { test } from "node:test";
import assert from "node:assert/strict";
import {
  STOCK_FEATURES,
  STOCK_FEATURE_WORDS,
  applyIso,
  assetVector,
  bbPercentile,
  bigMove,
  bigMoveSigma,
  e4LabelAfter,
  e4Tally,
  fitIso,
  fitLogit,
  impliedBigChance,
  logSd,
  logitP,
  normCdf,
  nr7,
  scoreFrozen,
  stockBarFeatures,
  stockVector,
  thinIso,
  topReasons,
  touchChance,
  volFromStraddle,
  type OHLCV,
} from "./explosive4.ts";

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
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

function walk(n: number, s: number, seed: number, withVol = true): OHLCV {
  const r = rng(seed);
  const c: number[] = [10];
  for (let i = 1; i < n; i++) c.push(c[i - 1] * Math.exp(s * gauss(r)));
  const h = c.map((x) => x * (1 + 0.01 * r()));
  const l = c.map((x) => x * (1 - 0.01 * r()));
  const o = c.map((x, i) => (i ? c[i - 1] : x));
  const v = withVol ? c.map(() => 1e6 * (0.5 + r())) : null;
  return { o, h, l, c, v };
}

test("ridge logistic recovers known weights on simulated data", () => {
  const r = rng(1);
  const xs: number[][] = [];
  const ys: number[] = [];
  for (let j = 0; j < 20000; j++) {
    const x = [gauss(r), gauss(r), gauss(r)];
    const p = 1 / (1 + Math.exp(-(-2 + 1.0 * x[0] - 0.5 * x[1])));
    xs.push(x);
    ys.push(r() < p ? 1 : 0);
  }
  const m = fitLogit(xs, ys);
  // Standardised weights equal raw ones here (unit-sd features), within sampling error.
  assert.ok(Math.abs(m.w[0] - 1) < 0.08, `w0 ${m.w[0]}`);
  assert.ok(Math.abs(m.w[1] + 0.5) < 0.08, `w1 ${m.w[1]}`);
  assert.ok(Math.abs(m.w[2]) < 0.08, `w2 ${m.w[2]}`);
  assert.ok(Math.abs(m.a + 2) < 0.1, `a ${m.a}`);
  // Weighted rows: duplicating every row by weight 2 gives the same fit as the rows twice.
  const w2 = fitLogit(xs, ys, { weights: xs.map(() => 2) });
  assert.ok(Math.abs(w2.w[0] - m.w[0]) < 0.01);
  assert.ok(logitP(m, [0, 0, 0]) > 0.09 && logitP(m, [0, 0, 0]) < 0.15);
});

test("ridge logistic stays finite on a heavy-tailed feature with a rare outcome and weights (the first stocks run diverged)", () => {
  const r = rng(7);
  const xs: number[][] = [];
  const ys: number[] = [];
  const ws: number[] = [];
  for (let j = 0; j < 30000; j++) {
    // A spike feature: almost always ~0, a few rows hundreds of sds out.
    const spike = r() < 0.001 ? 400 * r() : 0.01 * gauss(r);
    const x = [gauss(r), spike, Math.exp(3 * gauss(r))];
    const y = r() < 1 / (1 + Math.exp(-(-3 + 0.7 * x[0]))) ? 1 : 0;
    if (!y && r() < 2 / 3) continue;
    xs.push(x);
    ys.push(y);
    ws.push(y ? 1 : 3);
  }
  const m = fitLogit(xs, ys, { weights: ws });
  assert.ok(Number.isFinite(m.a) && Math.abs(m.a) < 20, `a ${m.a}`);
  assert.ok(m.w.every((w) => Number.isFinite(w) && Math.abs(w) < 20), `w ${m.w}`);
  assert.ok(Math.abs(m.w[0] - 0.7) < 0.15, `w0 ${m.w[0]}`);
});

test("isotonic calibration is non-decreasing, fits a step and interpolates", () => {
  const ps = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6];
  const ys = [0, 1, 0, 0, 1, 1];
  const iso = fitIso(ps, ys);
  for (let k = 1; k < iso.y.length; k++) assert.ok(iso.y[k] >= iso.y[k - 1]);
  assert.equal(applyIso(iso, 0.05), Math.max(0.001, iso.y[0]));
  assert.equal(applyIso(iso, 0.9), Math.min(0.999, iso.y[iso.y.length - 1]));
  assert.equal(applyIso(null, 0.3), 0.3);
  const thin = thinIso({ x: Array.from({ length: 200 }, (_, i) => i / 200), y: Array.from({ length: 200 }, (_, i) => i / 400) }, 20);
  assert.equal(thin.x.length, 20);
});

test("normal cdf and the touch chance agree with a simulation", () => {
  assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normCdf(1.96) - 0.975) < 1e-4);
  const s = 0.03;
  const h = 10;
  const x = 2 * s * Math.sqrt(h);
  const r = rng(7);
  let hit = 0;
  const N = 40000;
  for (let k = 0; k < N; k++) {
    let p = 0;
    for (let j = 0; j < h; j++) {
      p += s * gauss(r);
      if (Math.abs(p) >= x) {
        hit++;
        break;
      }
    }
  }
  const sim = hit / N;
  const est = touchChance(s, h, x, x);
  assert.ok(Math.abs(est - sim) < 0.02, `formula ${est} vs simulated ${sim}`);
  // A straddle at 10% of spot for 30 days is about 44% a year; the chance of a 25% move in 10 sessions is then small.
  const vol = volFromStraddle(0.1, 30);
  assert.ok(vol > 0.42 && vol < 0.46, `vol ${vol}`);
  const pi = impliedBigChance(vol, 10, 0.25, 252);
  assert.ok(pi > 0 && pi < 0.15, `implied ${pi}`);
});

test("labels: either-way moves within the window, null when the bars do not reach", () => {
  const c = [100, 101, 99, 126, 100, 100];
  assert.deepEqual(bigMove(c, 0, 5, 0.25), { big: 1, up: 1, down: 0 });
  assert.deepEqual(bigMove([100, 80, 74], 0, 2, 0.25), { big: 1, up: 0, down: 1 });
  assert.equal(bigMove(c, 3, 5, 0.25), null);
  assert.deepEqual(bigMove(c, 0, 2, 0.25), { big: 0, up: 0, down: 0 });
  const w = walk(400, 0.01, 3);
  const lab = bigMoveSigma(w.c, 300, 10);
  assert.ok(lab && lab.x > 0);
});

test("bar measures: NR7, Bollinger percentile and log sd", () => {
  const b: OHLCV = { o: [], h: [], l: [], c: [], v: null };
  for (let i = 0; i < 8; i++) {
    (b.c as number[]).push(10);
    (b.h as number[]).push(10 + (i === 7 ? 0.1 : 1));
    (b.l as number[]).push(10 - (i === 7 ? 0.1 : 1));
    (b.o as number[]).push(10);
  }
  assert.equal(nr7(b, 7), 1);
  assert.equal(nr7(b, 6), 0);
  const w = walk(400, 0.02, 9);
  const p = bbPercentile(w.c, 399, 120);
  assert.ok(p >= 0 && p <= 1);
  const sd = logSd(w.c, 399, 250);
  assert.ok(sd > 0.015 && sd < 0.025, `sd ${sd}`);
});

test("feature vectors are finite, the right length, and reasons come out in plain words", () => {
  const w = walk(300, 0.03, 11);
  const bar = stockBarFeatures(w, 299)!;
  assert.ok(bar);
  const x = stockVector(bar, { earnAhead: 3, earnSince: null, svRise: null, dtcRank: 0.9, siChange: 0.2 });
  assert.equal(x.length, STOCK_FEATURES.length);
  assert.ok(x.every(Number.isFinite));
  assert.equal(x[STOCK_FEATURES.indexOf("earnNext5")], 1);
  assert.equal(x[STOCK_FEATURES.indexOf("shortVolMissing")], 1);
  assert.equal(stockBarFeatures(w, 100), null);
  const a = assetVector(walk(400, 0.04, 12), 399, "coin");
  assert.ok(a && a.every(Number.isFinite));
  const fut = assetVector(walk(400, 0.01, 13, false), 399, "rates")!;
  assert.equal(fut[7], 0);
  assert.equal(fut[10], 1);
  const frozen = { month: "2026-11", features: STOCK_FEATURES, a: -3, w: STOCK_FEATURES.map((k) => (k === "earnNext5" ? 1 : k === "lvol20" ? 0.5 : 0)), mean: STOCK_FEATURES.map(() => 0), sd: STOCK_FEATURES.map(() => 1), iso: null, base: 0.06 };
  const s = scoreFrozen(frozen, x);
  assert.ok(s.p > 0 && s.p < 1);
  const reasons = topReasons(STOCK_FEATURES, STOCK_FEATURE_WORDS, s.contrib, x, frozen.w);
  assert.ok(reasons.includes("Reports earnings within 5 sessions"), reasons.join("|"));
  assert.ok(reasons.every((t) => !/NaN|undefined/.test(t)));
});

test("forward record: labels after the recorded day, and the tally counts graded rows and the top ten", () => {
  const days = ["d0", "d1", "d2", "d3"];
  assert.equal(e4LabelAfter(days, [10, 10.5, 13, 12], "d0", 0.25, false, 3), 1);
  assert.equal(e4LabelAfter(days, [10, 10.5, 11, 12], "d0", 0.25, false, 3), 0);
  assert.equal(e4LabelAfter(days, [10, 10.5, 11, 12], "d1", 0.25, false, 3), null, "the bars do not reach 3 sessions after d1");
  assert.equal(e4LabelAfter(days, [10, 10.5, 11, 12], "dx", 0.25, false, 3), null);
  assert.equal(e4LabelAfter(days, [100, 100, 100, 70], "d0", 0.3, true, 3), 1, "a log move of -0.357 passes 0.3");
  const rec = { day: "d0", group: "stocks" as const, v: "1", rows: [["A", "A", 0.4, null, 0.25, "d0"], ["B", "B", 0.1, null, 0.25, "d0"], ["C", "C", 0.2, 0.1, 0.25, "d0"]] as Array<[string, string, number, number | null, number, string]> };
  const t = e4Tally([{ rec, out: { gradedAt: "x", big: { A: 1, B: 0 }, missing: 1 } }, { rec: { ...rec, group: "coins" }, out: null }], "now");
  const s = t.groups.find((g) => g.group === "stocks")!;
  assert.equal(s.graded, 2);
  assert.equal(s.big, 1);
  assert.equal(s.topN, 2);
  assert.ok(Math.abs((s.meanP ?? 0) - 0.25) < 1e-12);
  assert.equal(t.groups.find((g) => g.group === "coins")!.sessions, 0);
});

// Bug sweep 3: the rebuilt stock list went empty, then partial, every evening while the board read the new session.
test("stocksToKeep: the last finished list stays until the board finishes the new session", async () => {
  const { stocksToKeep } = await import("./explosive4.ts");
  const row = { id: "AAA" } as never;
  const prev = { day: "2026-12-08", rows: [row, row, row], scored: 3, note: null };
  const empty = { day: "2026-12-09", rows: [], scored: 0, note: "No charted stock carries the bar readings yet." };
  const partial = { day: "2026-12-09", rows: [row], scored: 1, note: null };
  const kept = stocksToKeep(prev, empty, false);
  assert.equal(kept.scored, 3);
  assert.equal(kept.day, "2026-12-08");
  assert.match(kept.note ?? "", /from the 2026-12-08 session.*2026-12-09 session's charts are still being read \(0 scored so far\)/);
  assert.equal(stocksToKeep(prev, partial, false).scored, 3);
  // Finished: the new list replaces it, whatever its size.
  assert.equal(stocksToKeep(prev, partial, true), partial);
  // The same session being rebuilt, a first build, or an empty kept list: the new one is used.
  assert.equal(stocksToKeep(prev, { ...prev, scored: 2 }, false).scored, 2);
  assert.equal(stocksToKeep(null, empty, false), empty);
  assert.equal(stocksToKeep({ day: "2026-12-08", rows: [], scored: 0, note: null }, empty, false), empty);
});
