// learn6 item 3 (register 2026-12-21-learn6-bets-why-study, described only): the split of a band's result into the
// price edge against the mark and what the spread and the fee took, and the registered forward trigger.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { groupsOf, study, WHY_ID, type Cell } from "./bets-why.ts";

const cell = (o: Partial<Cell>): Cell => ({ venue: "kalshi", pb: 2, hb: 1, sides: 100, questions: 50, price: 0.4, won: 0.4, gap: 0, mean: -0.03, t: -2, eligible: true, early: { mean: -0.03, questions: 25 }, late: { mean: -0.03, questions: 25 }, ...o });

test("the study is registered, described only, with its trigger fixed", () => {
  const e = (JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")).entries as Array<Record<string, string>>).find((x) => x.id === WHY_ID)!;
  assert.match(e.claim, /DESCRIPTIVE ONLY/);
  assert.match(e.forwardTrigger, /at least 120 questions/);
});

test("a band's loss splits into the edge against the mark and the cost; cells are sides-weighted", () => {
  const g = groupsOf([cell({ won: 0.42, mean: -0.01 }), cell({ hb: 2, sides: 300, won: 0.38, mean: -0.05 })], "price")[0];
  assert.equal(g.sides, 400);
  assert.ok(Math.abs(g.won - 0.385) < 1e-9);
  assert.ok(Math.abs(g.edge - -0.015) < 1e-9);
  assert.ok(Math.abs(g.mean - -0.04) < 1e-9);
  assert.ok(Math.abs(g.cost - 0.025) < 1e-9, "edge less mean");
  assert.ok(g.fee > 0 && g.fee < g.cost, "Kalshi's fee at 40 cents is under the whole cost");
  assert.ok(Math.abs(g.spread + g.fee - g.cost) < 1e-12);
});

test("the trigger: an eligible positive cell, or a pooled band positive on both halves with 120 questions", () => {
  assert.equal(study([cell({})]).trigger.fires, false);
  assert.equal(study([cell({ mean: 0.01, eligible: true })]).trigger.cells.length, 1);
  assert.equal(study([cell({ mean: 0.01, eligible: false })]).trigger.fires, false, "ineligible, 50 questions");
  const pos = { mean: 0.01, won: 0.45, eligible: false, early: { mean: 0.01, questions: 40 }, late: { mean: 0.02, questions: 40 } };
  assert.equal(study([cell({ ...pos, questions: 70 }), cell({ ...pos, hb: 2, questions: 60 })]).trigger.bands.length, 1);
  assert.equal(study([cell({ ...pos, questions: 70 }), cell({ ...pos, hb: 2, questions: 60, late: { mean: -0.2, questions: 40 } })]).trigger.fires, false, "late half negative");
});

test("the committed read: no band qualified, and every band's edge against the mark is within a cent and a half", () => {
  const r = JSON.parse(readFileSync(new URL("../../research/learn6/bets-why.json", import.meta.url), "utf8"));
  assert.equal(r.registerId, WHY_ID);
  assert.equal(r.trigger.fires, false);
  for (const g of r.byPrice) { assert.ok(Math.abs(g.edge) < 0.015, `${g.venue} ${g.label}`); assert.ok(g.mean < 0); }
});
