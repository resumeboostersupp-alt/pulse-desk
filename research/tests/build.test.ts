// tests1: the ledger of checks holds every register entry once, with a reader's own answer, and is built from the files as they are.
//   node --experimental-strip-types --test research/tests/build.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register, sideOf, spanOf, unitOf } from "./build.ts";

const read = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const readings = read("./readings.json").entries as Record<string, [string, string, string]>;
const ledger = read("./ledger-of-checks.json") as { entries: Array<{ id: string; question: string; canAnswer: string; because: string; shown: string[]; checks: Record<string, string> }> };
const claims = read("./shown-claims.json").claims as Array<{ entries: string[]; asksThat: string; page: string }>;

test("every entry the ledger holds is in the register, in its order, once; the reader answered each of them", () => {
  const ids = register.map((e) => e.id);
  assert.deepEqual(ledger.entries.map((e) => e.id), ids.slice(0, ledger.entries.length), "the register is append-only, so later entries come after");
  assert.ok(ledger.entries.length >= 685);
  assert.deepEqual(Object.keys(readings).sort(), ledger.entries.map((e) => e.id).sort());
});

test("each has a plain question, one of three answers with its reason, and a place for rounds 2 to 10", () => {
  for (const e of ledger.entries) {
    assert.match(e.question, /^[A-Z0-9'].*\?$/, `${e.id}: ${e.question}`);
    assert.match(e.canAnswer, /^(yes|partly, because|no, because)$/, e.id);
    assert.ok(e.because.length > 8, `${e.id}: ${e.because}`);
    assert.ok(e.shown.length > 0, e.id);
    assert.deepEqual(Object.keys(e.checks), ["2", "3", "4", "5", "6", "7", "8", "9", "10"]);
  }
});

test("a shown claim names entries that exist, or says none stands behind it", () => {
  const ids = new Set(register.map((e) => e.id));
  for (const c of claims) {
    assert.match(c.asksThat, /^(yes|partly|no|none)$/, c.page);
    assert.equal(c.entries.length === 0, c.asksThat === "none", c.page);
    for (const id of c.entries) assert.ok(ids.has(id), `${c.page}: ${id}`);
  }
});

test("side, span and unit are read from an entry's words, and are left empty where it says none", () => {
  assert.equal(sideOf("stocks it rates BUY beat SPY; SELL trail it"), "buy and sell");
  assert.equal(sideOf("the likely laggards list"), "sell or avoid");
  assert.equal(sideOf("chances are closer to the outcome"), null);
  assert.equal(spanOf("beats SPY over the next 20 NYSE sessions after costs"), "20 NYSE sessions");
  assert.equal(spanOf("held to settlement"), "to settlement");
  assert.equal(spanOf("no span here"), null);
  assert.equal(unitOf("Statistic per session, the mean"), "per session");
});
