// node --experimental-strip-types --test src/lib/signals/same-contract.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { SAME_CONTRACT, withSameContracts } from "./same-contract.ts";

test("a micro contract with no reading takes its full-size contract's, and says so", () => {
  const cells = new Map([["ES=F", { code: 1, why: "Uptrend." }], ["MNQ=F", { code: -1, why: null }]]);
  withSameContracts(cells);
  assert.equal(cells.get("MES=F")?.code, 1);
  assert.match(cells.get("MES=F")!.why!, /^Read on ES=F, the full-size contract/);
  assert.equal(cells.get("MNQ=F")?.code, -1, "a contract's own reading is kept");
  assert.ok(!cells.has("MYM=F"), "no full-size reading: nothing made up");
});

test("every pair maps a smaller contract to a different full-size one, never a chain", () => {
  for (const [small, full] of Object.entries(SAME_CONTRACT)) {
    assert.notEqual(small, full);
    assert.ok(!(full in SAME_CONTRACT), `${full} is itself mapped`);
    assert.match(small, /=F$/);
    assert.match(full, /=F$/);
  }
});
