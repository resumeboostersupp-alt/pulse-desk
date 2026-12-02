import test from "node:test";
import assert from "node:assert/strict";
import { SAY, differsYesNo, stackRanges, stackYesNo, topRange } from "./stack.ts";

test("at weight 0 the mix is exactly the crowd's chance; each page shows the site's own call", () => {
  assert.equal(stackYesNo(0.62, 0.2, 0), 0.62);
  assert.equal(stackYesNo(0.62, null, 0.4), 0.62);
  assert.deepEqual(stackRanges([0.5, 0.3, 0.2], [0.1, 0.1, 0.8], 0), [0.5, 0.3, 0.2]);
  for (const s of Object.values(SAY)) assert.equal(s.b, 1, "our pick is the site's own call on every page (amendment 1)");
});

test("a weight moves the chance part of the way, and all the way at 1", () => {
  const half = stackYesNo(0.6, 0.2, 0.5);
  assert.ok(half < 0.6 && half > 0.2);
  assert.ok(Math.abs(stackYesNo(0.6, 0.2, 1) - 0.2) < 1e-9);
  const r = stackRanges([0.5, 0.3, 0.2], [0.1, 0.1, 0.8], 0.5);
  assert.ok(Math.abs(r.reduce((a, x) => a + x, 0) - 1) < 1e-9);
  assert.ok(r[2] > 0.2 && r[0] < 0.5);
});

test("a pick is named as different only past the registered margins", () => {
  assert.equal(differsYesNo(0.52, 0.49), false);
  assert.equal(differsYesNo(0.52, 0.44), true);
  assert.equal(differsYesNo(0.7, 0.6), false);
  assert.deepEqual(topRange([0.4, 0.38, 0.22], [0.39, 0.4, 0.21]), { crowdTop: 0, shownTop: 0 });
  assert.deepEqual(topRange([0.4, 0.38, 0.22], [0.35, 0.45, 0.2]), { crowdTop: 0, shownTop: 1 });
});
