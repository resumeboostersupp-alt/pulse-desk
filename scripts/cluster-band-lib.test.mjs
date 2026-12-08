// Math fix 2026-12-07: a calibration band's uncertainty counted by question, not by bet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clusteredBand, wilsonEff } from "./cluster-band-lib.mjs";

test("independent bets (one per question) keep the plain binomial z and bar", () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ cluster: `q${i}`, yes: i < 30, p: 0.2 }));
  const b = clusteredBand(rows);
  assert.equal(b.questions, 100);
  assert.ok(b.deff >= 1 && b.deff < 1.02, `${b.deff}`);
  assert.ok(Math.abs(b.zIid - (0.3 - 0.2) / Math.sqrt(0.2 * 0.8 / 100)) < 1e-12);
});

test("five bets that always settle together on each question count as about one bet each", () => {
  // 40 questions, 5 bets each, every bet in a question settling the same way: 12 of 40 questions came true.
  const rows = [];
  for (let q = 0; q < 40; q++) for (let k = 0; k < 5; k++) rows.push({ cluster: `q${q}`, yes: q < 12, p: 0.2 });
  const b = clusteredBand(rows);
  assert.equal(b.n, 200);
  assert.equal(b.questions, 40);
  assert.ok(Math.abs(b.deff - 5 * 40 / 39) < 1e-9, `${b.deff}`); // 5, times the G/(G-1) small-sample factor
  assert.ok(Math.abs(b.nEff - 200 / b.deff) < 1e-12);
  assert.ok(Math.abs(b.z - b.zIid / Math.sqrt(b.deff)) < 1e-12);
  assert.ok(Math.abs(b.zIid) >= 2 && Math.abs(b.z) < 2, "the independent z overstated the gap");
  const [lo, hi] = wilsonEff(b.came, b.nEff);
  const [lo0, hi0] = wilsonEff(b.came, b.n);
  assert.ok(hi - lo > 2 * (hi0 - lo0), "the bar widens by about the root of the design effect");
});

test("fewer than three questions: counted as one bet per question", () => {
  const b = clusteredBand([{ cluster: "a", yes: true, p: 0.5 }, { cluster: "a", yes: true, p: 0.5 }, { cluster: "b", yes: false, p: 0.5 }, { cluster: "b", yes: false, p: 0.5 }]);
  assert.equal(b.deff, 2);
  assert.equal(b.nEff, 2);
  assert.deepEqual(clusteredBand([]).n, 0);
});
