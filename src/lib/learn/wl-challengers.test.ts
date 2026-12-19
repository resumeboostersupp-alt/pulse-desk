// learn1 stage 2: the challengers' helpers and the promotion rule (register 2026-12-19-learn1-wl-promotion-rule).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "./wl-challengers.ts";
import * as W from "./wl-model.ts";

test("lastAtOrBelow and countIn count a half-open window", () => {
  const xs = [2, 5, 5, 9];
  assert.equal(C.lastAtOrBelow(xs, 1), -1);
  assert.equal(C.lastAtOrBelow(xs, 5), 2);
  assert.equal(C.countIn(xs, 2, 9), 3);
  assert.equal(C.countIn(xs, 5, 8), 0);
  assert.equal(C.countIn([], 0, 10), 0);
});

test("pastPercentile reads only earlier sessions and needs enough of them", () => {
  const q = Float64Array.from({ length: 400 }, (_, i) => i);
  assert.equal(C.pastPercentile(q, 300), 0.5); // above every earlier value
  assert.equal(C.pastPercentile(q, 100), 0); // fewer than 252 earlier values
  const flat = new Float64Array(400).fill(1);
  assert.equal(C.pastPercentile(flat, 399), 0); // ties count half
  q[350] = NaN;
  assert.equal(C.pastPercentile(q, 350), 0);
});

test("pUpperNormal and Holm", () => {
  assert.ok(Math.abs(C.pUpperNormal(1.96) - 0.025) < 1e-3);
  assert.ok(Math.abs(C.pUpperNormal(0) - 0.5) < 1e-6);
  assert.ok(C.pUpperNormal(-3) > 0.99);
  assert.deepEqual(C.holm([0.01, 0.04, 0.03, 0.2]), [true, false, false, false]);
  assert.deepEqual(C.holm([0.001, 0.012, 0.02, 0.2]), [true, true, true, false]);
});

test("promotion: only a passing challenger that beats the champion by t 2 and survives Holm is promoted, never live", () => {
  const arm = (challenger: "a1" | "a2", h: number, passes: boolean, t: number, ll: number) => ({ challenger, h, passes, gain: { mean: 0.001, t, dates: 60 }, reportLogLoss: ll });
  const cells = C.promotion([arm("a1", 5, true, 4, 0.68), arm("a2", 5, true, 5, 0.67), arm("a1", 20, false, 6, 0.6), arm("a2", 20, true, 1.5, 0.6)]);
  assert.equal(cells[0].promoted, "a2"); // both qualify at 5: the lower report log loss wins
  assert.equal(cells[0].live, false);
  assert.equal(cells[1].promoted, null);
  assert.match(cells[1].why, /a1: did not pass its model rule; a2: did not beat the champion by t 2/);
  const none = C.promotion([arm("a1", 20, true, 2.1, 0.6), arm("a2", 20, true, 2.05, 0.6), arm("a1", 5, true, 2.0, 0.6), arm("a2", 5, true, 2.02, 0.6)]);
  assert.ok(none.every((c) => c.promoted === null)); // t near 2 does not survive Holm over four arms
});

test("a challenger's added inputs reach every family and leave the champion's 21 untouched", () => {
  const r21 = Float64Array.from({ length: W.P }, (_, a) => (a % 5) / 10 - 0.2);
  const r25 = Float64Array.from([...r21, 0.3, -0.1, 0.2, 0.4]);
  const x21 = W.logitDesign(r21), x25 = W.logitDesign(r25);
  assert.equal(x21.length, W.LOGIT_COLS.length);
  assert.equal(x25.length, W.LOGIT_COLS.length + 4);
  assert.deepEqual(Array.from(x25.subarray(0, x21.length)), Array.from(x21));
  const R = W.rng(3);
  const rows = Array.from({ length: 600 }, () => Float64Array.from({ length: W.P + 4 }, () => R() - 0.5));
  const y = rows.map((r) => (r[W.P + 2] > 0 ? 1 : 0)); // only an added input carries the label
  const rank = W.fitRank(rows, y);
  assert.equal(rank.w.length, W.P + 4);
  assert.ok(Math.abs(rank.w[W.P + 2]) > 0.3);
  const gbt = W.fitGbt(rows, y, { trees: 5, depth: 2, lr: 0.3, bins: 16, minLeaf: 20 });
  assert.ok(gbt.trees.some((t) => t.splits.flat().some((s) => s?.a === W.P + 2)));
  assert.ok(W.scoreOf(gbt, rows.find((r) => r[W.P + 2] > 0.3)!) > W.scoreOf(gbt, rows.find((r) => r[W.P + 2] < -0.3)!));
});

import * as B from "./wl-survivor.ts";

test("survivorship check: per-date scoring ranks within the set, and the totals flag a flattering survivor set", () => {
  const R = W.rng(11);
  const fakeRaw = () => Float64Array.from({ length: W.P }, () => R());
  // a champion that only reads the first input (rank weight 1 on mom12_1)
  const ch: W.Champion = { family: "rank", members: [{ model: { kind: "rank", w: [1, ...new Array(W.P - 1).fill(0)] }, iso: { x: Array.from({ length: 101 }, (_, i) => -0.5 + i / 100), p: Array.from({ length: 101 }, (_, i) => 0.3 + (0.3 * i) / 100), n: 101 } }] };
  const rows = Array.from({ length: 200 }, () => { const raw = fakeRaw(); return { raw, ex: (raw[0] - 0.5) * 0.2, close: 20 }; });
  const s = B.scoreDate(rows, ch, { strongBuy: null, buy: null, sell: 0.4, strongSell: null });
  assert.equal(s.n, 200);
  assert.ok(s.auc! > 0.9);
  assert.ok(s.spread! > 0.1);
  assert.ok(s.bands.SELL[0] > 0 && s.bands.SELL[1] / s.bands.SELL[0] > 0.8);
  const t = B.totals([s, s, s, s], 20);
  assert.equal(t.dates, 4);
  assert.equal(t.names, 800);
  assert.equal(t.bands[0].rating, "SELL");
  const worse = B.totals([{ ...s, auc: s.auc! - 0.02, spread: s.spread! - 0.02 }, { ...s, auc: s.auc! - 0.02, spread: s.spread! - 0.02 }, { ...s, auc: s.auc! - 0.02, spread: s.spread! - 0.02 }], 20);
  assert.equal(B.flatters(worse, t), true);
  assert.equal(B.flatters(t, t), false);
});
