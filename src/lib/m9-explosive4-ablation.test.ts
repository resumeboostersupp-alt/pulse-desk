// models9 H8 (register 2026-12-14-m9-explosive4-earnings-short-ablation): the scorer's sets name real model inputs, its
// statistics helpers do what the entry says, and its verdict rule matches the entry (BH across the two sets).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STOCK_FEATURES } from "./explosive4.ts";
import { ID, SETS, bhAdjust, pUpper, verdictOf } from "../../scripts/backtest-m9-explosive4-ablation.mjs";

test("the two input sets are the earnings and short-selling inputs of the frozen model, disjoint", () => {
  const all = [...SETS.earn, ...SETS.short];
  for (const f of all) assert.ok((STOCK_FEATURES as readonly string[]).includes(f), f);
  assert.equal(new Set(all).size, all.length);
  assert.deepEqual(SETS.earn, ["earnNext5", "earnNext6to10", "earnJust"]);
  assert.deepEqual(SETS.short, ["shortVolRise", "shortVolMissing", "dtcRank", "siChange", "siMissing"]);
});

test("the entry exists and names this scorer", () => {
  const reg = JSON.parse(readFileSync(new URL("../../research/register.json", import.meta.url), "utf8")).entries as Array<{ id: string; runWhere?: string; claim?: string }>;
  const e = reg.find((x) => x.id === ID);
  assert.ok(e);
  assert.match(String(e.runWhere), /models9-actions\.sh/);
  for (const f of [...SETS.earn, ...SETS.short]) assert.ok(String(e.claim).includes(f), f);
});

test("one-sided p and Benjamini-Hochberg", () => {
  assert.ok(Math.abs(pUpper(1.959964) - 0.025) < 1e-4);
  assert.ok(Math.abs(pUpper(0) - 0.5) < 1e-6);
  assert.ok(pUpper(-3) > 0.99);
  assert.deepEqual(bhAdjust([0.01, 0.04]).map((x) => Math.round(x * 1e6) / 1e6), [0.02, 0.04]);
  assert.deepEqual(bhAdjust([0.04, 0.01]).map((x) => Math.round(x * 1e6) / 1e6), [0.04, 0.02]);
  assert.deepEqual(bhAdjust([0.3, 0.2]), [0.3, 0.3]);
});

test("the verdict rule is the entry's", () => {
  const s = (mean: number, t: number, first: number, second: number) => ({ dates: 35, mean, t, first, second });
  assert.equal(verdictOf(s(1e-5, 2.5, 1e-5, 1e-5), 5000, 0.02), "helps");
  assert.equal(verdictOf(s(1e-5, 2.5, 1e-5, 1e-5), 5000, 0.2), "no measurable help"); // fails BH
  assert.equal(verdictOf(s(1e-5, 2.5, -1e-6, 1e-5), 5000, 0.02), "no measurable help"); // one half not above zero
  assert.equal(verdictOf(s(-1e-5, -2.5, -1e-5, -1e-5), 5000, 1), "hurts");
  assert.equal(verdictOf(s(1e-5, 1.2, 1e-5, 1e-5), 5000, 0.2), "no measurable help");
  assert.equal(verdictOf({ dates: 29, mean: 1, t: 9, first: 1, second: 1 }, 5000, 0), "too few to tell");
  assert.equal(verdictOf(s(1e-5, 2.5, 1e-5, 1e-5), 99, 0.02), "too few to tell");
});
