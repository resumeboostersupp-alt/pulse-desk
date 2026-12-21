import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { IDS, holm, promotionCell, ranks, scoreChances, screenInputs, spearman } from "./learn6.ts";

const reg = JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries as Array<{ id: string; rule?: string; claim: string }>;

test("both learn6 entries are registered, the challenger with learn5's promotion rule", () => {
  for (const id of Object.values(IDS)) assert.ok(reg.some((e) => e.id === id), id);
  const c = reg.find((e) => e.id === IDS.challenger)!;
  assert.match(c.rule ?? "", /2026-12-20-learn5-wl-promotion-rule/);
  assert.match(c.rule ?? "", /\|t\| >= 2/);
  assert.match(reg.find((e) => e.id === IDS.screened)!.claim, /DESCRIPTIVE ONLY/);
});

test("ranks share ties; spearman reads order, not size", () => {
  assert.deepEqual(ranks([3, 1, 3, 2]), [2.5, 0, 2.5, 1]);
  const x = Array.from({ length: 40 }, (_, i) => i);
  assert.equal(spearman(x, x.map((v) => v ** 3)), 1);
  assert.equal(spearman(x, x.map((v) => -v)), -1);
  assert.equal(spearman(x.slice(0, 10), x.slice(0, 10)), null, "under 30 pairs");
  assert.equal(spearman(x, x.map(() => 1)), null, "no spread");
  assert.equal(spearman([...x, NaN], [...x, 5]), 1, "non-finite pairs dropped");
});

test("the input screen keeps |t| >= 2 either sign, and forms a challenger only with 2 or more", () => {
  const steady = Array.from({ length: 60 }, (_, i) => 0.03 + 0.01 * Math.sin(i));
  const noise = Array.from({ length: 60 }, (_, i) => (i % 2 ? 0.05 : -0.05));
  const r = screenInputs(["up", "down", "noise"], [steady, steady.map((v) => -v), noise], 20);
  assert.deepEqual(r.kept, ["up", "down"]);
  assert.equal(r.formed, true);
  assert.equal(screenInputs(["up", "noise"], [steady, noise], 5).formed, false);
  assert.equal(screenInputs(["few"], [[0.1, null]], 5).inputs[0].t, null);
});

test("scoreChances: a chance that orders the labels gives AUC 1 and a positive spread after costs", () => {
  const day = (k: number) => Array.from({ length: 50 }, (_, i) => ({ p: i / 50, ex: (i - 25) / 100 + k * 0.001, cost: 0.005 }));
  const s = scoreChances([day(0), day(1), day(2), day(3)], 0.5, 20);
  assert.equal(s.rows, 200);
  assert.equal(s.dates, 4);
  assert.equal(s.auc, 1);
  assert.ok((s.spreadAfterCosts.mean ?? 0) > 0.4);
  assert.ok((s.brierBase ?? 0) > 0);
  const flat = scoreChances([Array.from({ length: 10 }, () => ({ p: 0.5, ex: 0.01, cost: 0.005 }))], 0.5, 5);
  assert.equal(flat.spreadAfterCosts.n, 0, "under 30 rows: no spread");
});

test("Holm and the promotion cell", () => {
  assert.deepEqual(holm([0.01, 0.04]), [true, true]);
  assert.deepEqual(holm([0.03, 0.04]), [false, false]);
  assert.equal(promotionCell(20, true, true, 0.01, 2.5, true).promoted, true);
  assert.match(promotionCell(20, true, true, 0.01, 2.5, true).why, /promoted, not live/);
  assert.equal(promotionCell(20, false, true, 0.01, 2.5, true).promoted, false);
  assert.match(promotionCell(5, true, false, 0.01, 2.5, true).why, /model rule/);
  assert.match(promotionCell(5, true, true, 0.01, 1.5, true).why, /log loss/);
  assert.match(promotionCell(5, true, true, 0.01, 2.5, false).why, /Holm/);
});

test("item 4: the best-buy formula's report-card row says what it has written and why the latest was not", async () => {
  const { CARDS, rowOf, writtenWords } = await import("./report-card.ts");
  const { formulaWhy } = await import("./report-card.server.ts");
  const note = "; formula: no likely-laggard list stored yet; graded 0, waiting 0";
  const why = formulaWhy(note);
  assert.match(why ?? "", /^no likely-laggard list stored yet \(the formula's veto; learn2's monthly lists start in January 2027\)$/);
  assert.equal(formulaWhy("; formula: 2027-01-04 written (10 names, pool 300, 12 left out as likely laggards); graded 0, waiting 2"), null);
  assert.equal(formulaWhy("; formula: 2027-01-04 already written; graded 0, waiting 2"), null);
  assert.equal(formulaWhy("; formula: no model ratings stored for 2027-01-05"), "no model ratings stored for 2027-01-05");
  const def = CARDS.find((c) => c.id === "stocks-formula")!;
  const r = rowOf(def, [], new Date().toISOString(), { written: { sessions: 0, firstDay: null, why } });
  assert.equal(r.tooFew, true);
  assert.match(r.line, /0 sessions written; the latest was not: no likely-laggard list stored yet/);
  assert.equal(writtenWords({ sessions: 12, firstDay: "2027-01-04", why: null }), " 12 sessions written since 2027-01-04.");
  assert.equal(writtenWords(null), "");
});

test("the results file: both entries' hashes match the register, the champion reproduced, nothing promoted", async () => {
  const { createHash } = await import("node:crypto");
  const { learn6Results: r } = await import("./learn6-results.ts");
  assert.ok(r);
  for (const [k, id] of Object.entries(IDS)) {
    const e = reg.find((x) => x.id === id)!;
    assert.equal(r.entries[k].sha256, createHash("sha256").update(JSON.stringify(e)).digest("hex"), `${id} changed after the run`);
  }
  assert.equal(r.data.champion.reproducesWl1, true);
  assert.ok(r.promotion.cells.every((c: { promoted: boolean }) => !c.promoted));
  const { learn6Lines } = await import("./learn6-words.ts");
  const { learn6Challenger, learn6Screened } = await import("./learn6-arms.ts");
  const lines = learn6Lines(learn6Screened, learn6Challenger);
  assert.deepEqual(lines.map((l) => l.verdict), ["described only, changes no verdict", "did not pass; the champion is kept"]);
  assert.deepEqual(learn6Lines(null, null).map((l) => l.verdict), ["not yet run", "not yet run"]);
  for (const l of lines) assert.doesNotMatch(l.said, /\bbuy\b|\bsell now\b|\border\b/i);
});
