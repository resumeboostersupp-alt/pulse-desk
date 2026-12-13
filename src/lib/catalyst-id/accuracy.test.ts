// The measured accuracy of the catalyst identifier: recomputed from the labelled fixture on every run and compared
// with the frozen figures the chips read their "firm" / "possible" from.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ACCURACY, MIN_HELDOUT, PRECISION_BAR } from "./accuracy-results.ts";
import { oldRulesGuess, predict, scoreSplit, type LabelledItem } from "./accuracy.ts";
import { textConfidence } from "./identify.ts";
import { RULES_VERSION } from "./rules.ts";
import { CATALYST_TYPES } from "./types.ts";

const doc = JSON.parse(readFileSync(new URL("../../../data/fixtures/catalyst-id-labels.json", import.meta.url), "utf8")) as { labelled: string; items: LabelledItem[] };

test("the fixture: at least 400 real items, split in two by id, labels from the fixed vocabulary", () => {
  assert.ok(doc.items.length >= 400);
  assert.equal(new Set(doc.items.map((i) => i.id)).size, doc.items.length);
  const dev = doc.items.filter((i) => i.split === "dev").length;
  assert.ok(dev >= 180 && doc.items.length - dev >= 180, "roughly half held out");
  for (const i of doc.items) {
    assert.equal(i.split, parseInt(i.id.slice(-1), 16) % 2 === 0 ? "dev" : "heldout");
    assert.ok(i.label.cls === "none" || (CATALYST_TYPES as readonly string[]).includes(i.label.cls), `${i.id}: ${i.label.cls}`);
    assert.ok(i.snippet.length <= 240);
  }
});

test("the frozen figures are what the rules score on the fixture today", () => {
  assert.equal(ACCURACY.rulesVersion, RULES_VERSION, "rules changed: bump RULES_VERSION and re-run scripts/catalyst-id-accuracy.mjs");
  assert.equal(ACCURACY.fixtureItems, doc.items.length);
  assert.deepEqual(scoreSplit(doc.items.filter((i) => i.split === "dev"), predict), ACCURACY.dev);
  assert.deepEqual(scoreSplit(doc.items.filter((i) => i.split === "heldout"), predict), ACCURACY.heldout);
  assert.deepEqual(scoreSplit(doc.items.filter((i) => i.split === "heldout"), oldRulesGuess), ACCURACY.oldRulesHeldout);
});

test("a type is firm only on enough held-out cases at the precision bar; everything else says possible", () => {
  for (const t of CATALYST_TYPES) {
    const a = ACCURACY.heldout.byType[t];
    const firm = !!a && a.predicted >= MIN_HELDOUT && (a.precision ?? 0) >= PRECISION_BAR;
    assert.equal(textConfidence(t), firm ? "firm" : "possible", t);
  }
  assert.equal(textConfidence("solicitation"), "firm");
  assert.equal(textConfidence("short_report"), "possible", "no real case in the fixture: unmeasured");
  assert.ok(ACCURACY.heldout.accuracy > ACCURACY.oldRulesHeldout.accuracy, "the new rules beat the old word rules on the held-out half");
});
