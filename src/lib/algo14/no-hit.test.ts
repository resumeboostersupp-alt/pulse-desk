// algo14: the indicator rule's two forward records show no hit rate while they are open, as their entries say.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NO_HIT_WHILE_OPEN, hitHidden } from "./no-hit.ts";
import { ruleLineText } from "../screener-best.ts";
import { CARDS, rowOf } from "../learn/report-card.ts";

test("the entries' own words name both records, and no other entry says the same", () => {
  const entries = (JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")) as { entries: Array<{ id: string; display?: unknown }> }).entries;
  assert.deepEqual(new Set(entries.filter((e) => /While this entry is open[^.]*never a hit rate/.test(String(e.display ?? ""))).map((e) => e.id)), NO_HIT_WHILE_OPEN);
});

test("open: 'not tested yet' in place of the hit and base rates; judged: both are back; another record is unchanged", () => {
  for (const registerId of NO_HIT_WHILE_OPEN) {
    const r = { registerId, label: "Rule", graded: 12, names: 400, hitRate: 0.61, baseRate: 0.48, mean: 0.01, horizon: "20 sessions" };
    assert.doesNotMatch(ruleLineText({ ...r, status: "running" }), /beat SPY|61%|48%/);
    assert.match(ruleLineText({ ...r, status: "running" }), /not tested yet, so no hit rate is shown until it is judged/);
    assert.match(ruleLineText({ ...r, status: "did not pass" }), /61% beat SPY \(base rate 48%/);
    for (const def of CARDS.filter((c) => c.registerId === registerId)) {
      const days = Array.from({ length: 60 }, (_, i) => ({ day: `s${i}`, xs: Array.from({ length: 20 }, (_, k) => (k % 3 ? 0.01 : -0.01)) }));
      const open = rowOf(def, days, "2027-04-01T00:00:00Z");
      assert.equal(open.tooFew, false);
      assert.equal(open.hitRate, null, def.id);
      assert.doesNotMatch(open.line, /right \d/);
      assert.ok(rowOf(def, days, "2027-07-01T00:00:00Z", { verdict: "passed" }).hitRate! > 0.5);
    }
  }
  assert.equal(hitHidden("2026-12-21-screener4-best-buys-forward", "running"), false);
});
