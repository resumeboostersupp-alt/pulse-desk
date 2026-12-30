// sig25: the page words, the ledger and the map agree with the stored results, and nothing reads as a reason to buy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sig25 } from "./results.ts";
import { CELLS } from "./batch.ts";
import { againLine, cellOf, sig25CellVerdicts, sig25Outcome } from "./said.ts";
import { verdictFor } from "../test-ledger.ts";

const full = JSON.parse(readFileSync(new URL("../../../research/sig25/results.json", import.meta.url), "utf8"));

test("the small file the pages read is the stored result, cell by cell", () => {
  assert.deepEqual(sig25.cells.map((c) => c.id), [...CELLS]);
  for (const c of full.cells) {
    const s = cellOf(c.id);
    assert.deepEqual([s.verdict, s.calls, s.days, s.lead, s.t], [c.verdict, c.calls, c.judged.days, c.judged.mean, c.judged.t]);
  }
});

test("the ledger says what the cells say, and that one question was scored again", async () => {
  const o = sig25Outcome();
  assert.equal(sig25.cells.some((c) => c.verdict === "passed"), o.verdict === "passed in part");
  assert.match(o.said ?? "", /scored 3 times/);
  const row = await verdictFor(sig25.registerId, JSON.parse(readFileSync(new URL("../../../research/register.json", import.meta.url), "utf8")).entries);
  assert.deepEqual([row.verdict, row.said], [o.verdict, o.said]);
  assert.equal(sig25CellVerdicts()["EXT L"], "too few to tell");
});

test("every line gives its result plainly and none calls anything a buy", () => {
  for (const id of ["STOP", "MAX", "BOUNCE", "STRONG", "AGE", "VM1"] as const) {
    const l = againLine(id);
    assert.doesNotMatch(l, /NaN|undefined|Infinity|\bBUY\b/);
    assert.match(l, /[0-9]/);
  }
  for (const id of ["BOUNCE", "STRONG"] as const) assert.match(againLine(id), cellOf(id).lead < 0 ? /behind SPY.*did not pass/ : /ahead of SPY/);
});
