// The pure parts of the options-lean history test (register 2026-12-05-options-lean-history).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LEAN_RULE, cellSeries, cellVerdict, midrankPercentiles, neweyWest, placebo, relativeShare, rng, scoreCell, sessionGaps } from "./options-lean-lib.mjs";

test("the rule's numbers are the register entry's", () => {
  const reg = JSON.parse(readFileSync(new URL("../research/register.json", import.meta.url), "utf8"));
  const e = reg.entries.find((x) => x.id === LEAN_RULE.registerId);
  assert.ok(e, "entry registered");
  assert.equal(e.registered, "2026-12-05");
  assert.match(e.passRule, /2\.3 standard errors in BOTH halves/);
  assert.match(e.passRule, /0\.5%/);
  assert.match(e.passRule, /fewer than 250 sessions/);
  assert.match(e.passRule, /under 500/);
  assert.match(e.procedure, /at least 100 standard contracts/);
  assert.match(e.procedure, /at or above 0\.8/);
  assert.match(e.procedure, /below 0\.2/);
  assert.match(e.placebo, /200 draws/);
  assert.match(e.placebo, /20261205/);
  assert.match(e.placebo, /more than 10%/);
  assert.match(e.data, /2024-12-02 through 2026-10-30/);
  assert.equal(LEAN_RULE.bar, 2.3);
  assert.equal(LEAN_RULE.seed, 20261205);
});

test("ties share their average rank", () => {
  assert.deepEqual(midrankPercentiles([0.5, 0.1, 0.5, 0.9]), [0.5, 0.125, 0.5, 0.875]);
});

test("a session's fifths are the top and bottom by call share, against the same-day mean", () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ share: i / 100, ret: i < 20 ? -0.01 : i >= 80 ? 0.02 : 0 }));
  const g = sessionGaps(rows);
  assert.equal(g.n, 100);
  assert.equal(g.calls.n, 20);
  assert.equal(g.puts.n, 20);
  const base = (20 * -0.01 + 20 * 0.02) / 100;
  assert.ok(Math.abs(g.calls.gap - (0.02 - base)) < 1e-12);
  assert.ok(Math.abs(g.puts.gap - (-0.01 - base)) < 1e-12);
  assert.equal(sessionGaps(rows.slice(0, 99)), null, "fewer than 100 eligible: not counted");
});

test("Newey-West with no lags is the plain standard error (population variance)", () => {
  const xs = [1, 2, 3, 4, 5];
  const r = neweyWest(xs, 0);
  assert.equal(r.mean, 3);
  assert.ok(Math.abs(r.se - Math.sqrt(2 / 5)) < 1e-12);
  // Positive autocorrelation widens it.
  assert.ok(neweyWest(xs, 2).se > r.se);
});

test("a cell passes only beyond the bar in the stated direction in both halves", () => {
  const draw = rng(1);
  const up = Array.from({ length: 300 }, (_, i) => ({ day: `d${String(i).padStart(3, "0")}`, gap: 0.01 + (draw() - 0.5) * 0.002 }));
  assert.equal(scoreCell("calls", 5, up).pass, true);
  assert.equal(scoreCell("puts", 5, up).pass, false);
  const down = up.map((x) => ({ ...x, gap: -x.gap }));
  assert.equal(scoreCell("puts", 5, down).pass, true);
  // After a cost bigger than the gap, the calls cell no longer passes.
  assert.equal(scoreCell("calls", 5, up, LEAN_RULE, 0.02).pass, false);
});

test("verdicts: void and placebo first, then too few, then the rule", () => {
  const pass = { pass: true };
  const fail = { pass: false };
  assert.equal(cellVerdict({ arm: "calls", score: pass, afterCost: pass, placeboShare: 0, tooFew: false, voided: true }), "VOID");
  assert.equal(cellVerdict({ arm: "calls", score: pass, afterCost: pass, placeboShare: 0.2, tooFew: false, voided: false }), "VOID");
  assert.equal(cellVerdict({ arm: "calls", score: pass, afterCost: pass, placeboShare: 0, tooFew: true, voided: false }), "TOO FEW TO TELL");
  assert.equal(cellVerdict({ arm: "calls", score: pass, afterCost: fail, placeboShare: 0, tooFew: false, voided: false }), "PASS");
  assert.equal(cellVerdict({ arm: "calls", score: pass, afterCost: pass, placeboShare: 0, tooFew: false, voided: false }), "USABLE");
  assert.equal(cellVerdict({ arm: "puts", score: pass, afterCost: null, placeboShare: 0, tooFew: false, voided: false }), "PASS");
  assert.equal(cellVerdict({ arm: "puts", score: fail, afterCost: null, placeboShare: 0, tooFew: false, voided: false }), "NO EDGE");
});

test("the placebo on pure noise rarely passes, and is the same on every run", () => {
  const draw = rng(7);
  const sessions = Array.from({ length: 60 }, (_, d) => ({
    day: `2025-01-${String(d).padStart(2, "0")}`,
    rows: Object.fromEntries(LEAN_RULE.horizons.map((h) => [h, Array.from({ length: 120 }, () => ({ share: draw(), ret: (draw() - 0.5) * 0.1 }))])),
  }));
  const a = placebo(sessions, LEAN_RULE, 20);
  const b = placebo(sessions, LEAN_RULE, 20);
  assert.deepEqual(a, b);
  for (const v of Object.values(a)) assert.ok(v <= 0.1);
  const { series } = cellSeries(sessions);
  assert.equal(series["calls-5"].length, 60);
});

test("lean against its own usual needs at least 10 prior sessions", () => {
  assert.equal(relativeShare(0.6, Array(9).fill(0.5)), null);
  assert.ok(Math.abs(relativeShare(0.6, [...Array(10).fill(0.5), null]) - 0.1) < 1e-12);
});
