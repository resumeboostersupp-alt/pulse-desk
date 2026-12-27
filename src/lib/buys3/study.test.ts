import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as S from "./study.ts";
import { mulberry } from "../ratings6/study.ts";

const pairsOf = (b: S.Ohlc[]) => b.slice(1).map((x, i) => [b[i], x] as const);

test("both estimators recover a known gap and see almost none where there is none", () => {
  for (const [gap, lo, hi] of [[0.01, 0.0085, 0.0115], [0.004, 0.003, 0.005], [0, 0, 0.0016]] as const) {
    const R = mulberry(5);
    const ar: number[] = [], ed: number[] = [];
    for (let k = 0; k < 60; k++) { const p = pairsOf(S.madeUpBars(R, 120, gap, 0.015, 200)); ar.push(S.arSquared(p)!); ed.push(S.edgeSquared(p)!); }
    for (const g of [S.gapOf(ar).gap!, S.gapOf(ed).gap!]) assert.ok(g >= lo && g <= hi, `gap ${gap} read as ${g}`);
  }
});

test("negative squared gaps are kept, not cut at zero", () => {
  assert.equal(S.gapOf([-1, -1, -1]).gap, 0);
  assert.ok(Math.abs(S.gapOf([4e-6, -2e-6, 4e-6, -2e-6]).gap! - 1e-3) < 1e-12);
});

test("the cost rule rounds up, adds slippage and stays between its ends", () => {
  assert.equal(S.costRule(0.0002, 0.0001, 0.0001), 0.0015);
  assert.equal(S.costRule(0.0011, 0.0004, 0.0002), 0.0025);
  assert.equal(S.costRule(0.0015, 0.0004, 0.0002), 0.0025);
  assert.equal(S.costRule(0.02, 0, 0), 0.005);
  assert.equal(S.holdBand(99e6), "mid");
  assert.equal(S.holdBand(1e8), "large");
});

test("days whose prices cannot be true are not used", () => {
  assert.ok(S.usable({ o: 10, h: 11, l: 9, c: 10 }));
  assert.ok(!S.usable({ o: 12, h: 11, l: 9, c: 10 }));
  assert.ok(!S.usable({ o: 10, h: 11, l: 0, c: 10 }));
  assert.ok(!S.usable({ o: NaN, h: 11, l: 9, c: 10 }));
});

test("the bound: all lost, spread losses, and the multiple that brings a gap to zero", () => {
  const x = { net: 0, spy: 0, cost: 0, h: 250, gone: 0.05, goneLater: 0.1 };
  const b = S.levelBound(x);
  assert.ok(Math.abs(b.a + 0.05) < 1e-12);
  assert.ok(Math.abs(b.b + 0.05 + 0.05 * 0.9) < 1e-12);
  assert.ok(S.levelBound(x, -0.25).a > 0, "a takeover gain lifts it");
  assert.ok(Math.abs(S.gapBound(0.02, 0.1, 0.05, 0, 0, 0) + 0.03) < 1e-12);
  assert.ok(Math.abs(S.breakEvenMultiple(0.02, 0.05, 0, 0, 0)! - 1.4) < 1e-12);
  assert.equal(S.breakEvenMultiple(0.02, 0, 0, 0, 0), null);
});

test("price only: the dividend steps come out of an adjusted series", () => {
  const days = ["2026-01-02", "2026-01-05", "2026-01-06"];
  assert.deepEqual([...S.priceOnly(days, [98, 99, 101], [["2026-01-05", 1.01]])].map((v) => Math.round(v * 100) / 100), [98.98, 99, 101]);
  const { steps } = JSON.parse(readFileSync(new URL("../../../research/buys3/spy-dividends.json", import.meta.url), "utf8"));
  assert.ok(steps.length > 60 && steps.every(([d, f]: [string, number]) => /^\d{4}-\d\d-\d\d$/.test(d) && f > 1 && f < 1.02));
});

test("the long-hold verdict asks for both comparisons, both periods and the whole register", () => {
  const s = (mean: number, t: number, blocks = 9) => ({ blocks, mean, t, p: 0.001, firstHalf: mean, secondHalf: mean });
  const ok = { discG: s(0.01, 1), confD: s(0.02, 3), confG: s(0.02, 3) };
  assert.equal(S.holdVerdict(ok, 250, 0.01).verdict, "passed");
  assert.equal(S.holdVerdict(ok, 250, 0.2).verdict, "did not pass");
  assert.match(S.holdVerdict({ ...ok, confD: s(-0.01, -1) }, 250, 0.01).why, /behind SPY/);
  assert.equal(S.holdVerdict({ ...ok, confD: s(0.02, 3, 7) }, 250, 0.01).verdict, "too few to tell");
  assert.equal(S.holdP({ ...ok, confD: s(0.02, 3, 7) }), 1);
});

test("a window belongs to the earlier period only when it ends there", () => {
  const master = ["2016-12-29", "2016-12-30", "2017-01-03", "2017-01-04"];
  assert.ok(S.inPeriod({ m: 0, day: master[0] }, 1, "disc", master));
  assert.ok(!S.inPeriod({ m: 1, day: master[1] }, 1, "disc", master));
  assert.ok(!S.inPeriod({ m: 1, day: master[1] }, 1, "conf", master));
  assert.ok(S.inPeriod({ m: 2, day: master[2] }, 1, "conf", master));
});
