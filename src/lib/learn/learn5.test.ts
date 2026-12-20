import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { F, IDS, applyPlatt, chooseWeights, dateMean, ece, fitPlatt, holm, placeboOf, topOf, type PoolName } from "./learn5.ts";

const register = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries as Array<Record<string, unknown>>;

test("every learn5 id is registered, and the formula's fixed numbers are the entry's", () => {
  for (const id of Object.values(IDS)) assert.ok(register.some((e) => e.id === id), id);
  const e = register.find((x) => x.id === IDS.formula) as { rule: Record<string, string>; passRule: string; heldOut: string };
  assert.match(e.rule.weights, /\{0, 0\.25, 0\.5, 1\}/);
  assert.deepEqual([...F.grid], [0, 0.25, 0.5, 1]);
  assert.match(e.rule.top, /ten highest/);
  assert.equal(F.top, 10);
  assert.match(e.rule.top, /at least 20 pool names/);
  assert.equal(F.minPool, 20);
  assert.match(e.rule.veto, /lowest tenth/);
  assert.equal(F.vetoShare, 0.1);
  assert.match(e.passRule, /seed 20261220/);
  assert.equal(F.placeboSeed, 20261220);
  assert.match(e.passRule, /at least 40 report dates/);
  assert.equal(F.minReportDates, 40);
  assert.match(e.heldOut, /first 12 dates/);
  assert.equal(F.purgeDates, 12);
  assert.match(e.rule.score, /last 63 sessions/);
  assert.equal(F.insiderWindow, 63);
});

test("Platt: the identity map is found on calibrated chances, and a squeezed chance is stretched back", () => {
  let s = 1;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  const p: number[] = [], y: number[] = [];
  for (let i = 0; i < 20000; i++) { const q = 0.05 + 0.9 * rnd(); p.push(q); y.push(rnd() < q ? 1 : 0); }
  const m = fitPlatt(p, y);
  assert.ok(Math.abs(m.a) < 0.08 && Math.abs(m.b - 1) < 0.08, JSON.stringify(m));
  // a chance squeezed toward 0.5 (true chance = q, shown = 0.5 + (q - 0.5) / 3)
  const shown = p.map((q) => 0.5 + (q - 0.5) / 3);
  const m2 = fitPlatt(shown, y);
  assert.ok(m2.b > 2, JSON.stringify(m2));
  assert.ok(ece(shown.map((q) => applyPlatt(m2, q)), y) < ece(shown, y));
});

test("ECE: zero when every bin's chance came true at that rate, the gap otherwise", () => {
  assert.equal(ece([0.25, 0.25, 0.25, 0.25], [1, 0, 0, 0]), 0);
  assert.ok(Math.abs(ece([0.85, 0.85], [0, 0]) - 0.85) < 1e-12);
});

test("Holm across two horizons: the smaller p is judged at alpha/2", () => {
  assert.deepEqual(holm([0.02, 0.04]), [true, true]);
  assert.deepEqual(holm([0.03, 0.01]), [true, true]);
  assert.deepEqual(holm([0.026, 0.3]), [false, false]);
});

const name = (sym: string, chance: number, strong: number, insiders: number, ex20: number): PoolName => ({ sym, chance, strong, insiders, ex: { 20: ex20, 60: ex20 * 2 } });

test("topOf: rank of chance plus the weighted flags; ties by chance, then symbol", () => {
  const pool = [name("A", 0.6, 0, 0, 0), name("B", 0.5, 1, 0, 0), name("C", 0.4, 0, 1, 0), name("D", 0.3, 1, 1, 0)];
  assert.deepEqual(topOf(pool, 0, 0, 4).map((x) => x.sym), ["A", "B", "C", "D"]);
  // wS 1: B 2/3 + 1, D 0 + 1, A 1, C 1/3 -> B, then A (1, chance 0.6) beats D (1, chance 0.3)
  assert.deepEqual(topOf(pool, 1, 0, 4).map((x) => x.sym), ["B", "A", "D", "C"]);
  assert.deepEqual(topOf(pool, 1, 1, 1).map((x) => x.sym), ["D"]);
});

test("chooseWeights reads the 20-session excess on the dates it is given only, ties to the smaller weights", () => {
  // insiders carry the return: wI > 0 wins; the smallest such wI with wS 0 is chosen on a tie
  const dates = Array.from({ length: 5 }, (_, k) => ({ day: `2024-01-0${k + 1}`, pool: Array.from({ length: 30 }, (_, i) => name(`S${i}`, i / 30, 0, i < 10 ? 1 : 0, i < 10 ? 0.05 : -0.01)) }));
  const c = chooseWeights(dates);
  assert.equal(c.tried.length, 16);
  assert.equal(c.chosen?.wS, 0);
  assert.ok((c.chosen?.wI ?? 0) >= 0.25);
  // with no signal at all, the first pair (0, 0) is kept
  const flat = dates.map((d) => ({ ...d, pool: d.pool.map((x) => ({ ...x, ex: { 20: 0.01, 60: 0.01 } })) }));
  assert.deepEqual([chooseWeights(flat).chosen?.wS, chooseWeights(flat).chosen?.wI], [0, 0]);
});

test("dateMean skips unlabelled names; the placebo is fixed by symbol and day", () => {
  assert.equal(dateMean([name("A", 0, 0, 0, 0.02), name("B", 0, 0, 0, NaN)], 20), 0.02);
  assert.equal(dateMean([name("B", 0, 0, 0, NaN)], 20), null);
  const pool = Array.from({ length: 40 }, (_, i) => name(`S${i}`, i / 40, 0, 0, 0));
  const a = placeboOf(pool, "2024-01-02").map((x) => x.sym), b = placeboOf([...pool].reverse(), "2024-01-02").map((x) => x.sym);
  assert.deepEqual(a, b);
  assert.equal(a.length, 10);
  assert.notDeepEqual(a, placeboOf(pool, "2024-01-03").map((x) => x.sym));
});

test("the words: not yet run until a real results file is in; a failed formula keeps Best buys ranked by evidence alone", async () => {
  const { learn5Lines, bestBuysFormulaNote, LEARN5_IDS } = await import("./learn5-words.ts");
  const { learn5Results } = await import("./learn5-results.ts");
  assert.deepEqual(Object.values(LEARN5_IDS), Object.values(IDS));
  for (const r of [null, { smoke: true }]) {
    assert.ok(learn5Lines(r).every((l) => l.verdict === "not yet run"));
    assert.match(bestBuysFormulaNote(r), /not yet run; this list is ranked by evidence alone/);
  }
  if (learn5Results) assert.equal(learn5Results.smoke, false, "the shipped results file is a real run");
  const h = (hh: number, passes: boolean) => ({ h: hh, passes, report: { from: "2025-07-25", to: "2026-11-02", auc: 0.5, spreadAfterCosts: { mean: -0.01, t: -1 } }, champion: { report: { auc: 0.497 } }, headToHead: { rows: 1000, gain: -0.001, t: -0.5 } });
  const r = {
    smoke: false, generatedAt: "2026-12-21T00:00:00Z", data: { clean: { stocks: 3000, rows: 400000 } },
    refit: { horizons: [h(5, false), h(20, false)] },
    promotion: { cells: [{ h: 5, promoted: false, why: "the refit did not pass its model rule, so the champion is kept" }, { h: 20, promoted: false, why: "x" }] },
    recalibration: { shipped: false, horizons: [{ h: 5, passes: false, brierShown: 0.25, brierRecal: 0.25, t: 0.1, eceShown: 0.01, eceRecal: 0.02 }] },
    formula: { verdict: "did not pass", forwardStarts: false, selection: { dates: 50 }, report: { dates: 45, from: "2025-08-01", to: "2026-09-01" }, weights: { wS: 0, wI: 0.5 }, horizons: [{ h: 20, mean: -0.002, t: -0.4, placebo: { mean: 0.001 }, void: false }] },
  };
  const lines = learn5Lines(r);
  assert.deepEqual(lines.map((l) => l.verdict), ["did not pass", "champion kept", "did not pass; the chance stays as it is", "did not pass; Best buys stays ranked by evidence alone"]);
  assert.match(lines[3].said, /-0\.20% against SPY after costs/);
  assert.match(bestBuysFormulaNote(r), /did not pass its held-out test \(did not pass\), so this list stays ranked by evidence alone/);
  assert.match(bestBuysFormulaNote({ ...r, formula: { ...r.formula, forwardStarts: true } }), /tested forward, not yet proven/);
  const part = { ...r, formula: { ...r.formula, verdict: "passed in part", forwardStarts: true, horizons: [{ h: 20, passes: true, mean: 0.04, t: 2.4, placebo: { mean: 0.01 } }, { h: 60, passes: false, mean: 0.03, t: 1.1, placebo: { mean: 0 } }] } };
  assert.equal(learn5Lines(part)[3].verdict, "passed on the held-out years at 20 sessions, not at 60 (today's listings only); tested forward, not yet proven");
  // the shipped file reads the same way
  if (learn5Results?.formula?.forwardStarts) assert.match(learn5Lines(learn5Results)[3].verdict, /tested forward, not yet proven/);
});

test("the robustness line is described only and reads its own file", async () => {
  const { robustLine } = await import("./learn5-words.ts");
  const { learn5Robust } = await import("./learn5-robust-results.ts");
  assert.equal(robustLine(null), null);
  assert.equal(robustLine({ smoke: true }), null);
  if (learn5Robust) {
    const l = robustLine(learn5Robust)!;
    assert.equal(l.verdict, "described only, changes no verdict");
    assert.match(l.said, new RegExp(`${learn5Robust.labels20.above100} of`));
    assert.equal(learn5Robust.reproduces, true, "the check recomputed the same formula the run judged");
  }
});
