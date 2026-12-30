// buytest2: the second program (research/buytest/second/bench.py, written from the rules page alone) agrees with the
// bench on worlds full of trouble, and the comparison itself can fail.
//   node --experimental-strip-types --test src/lib/buytest/second.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { compareRough, differences, second } from "../../../scripts/buytest2-compare.mjs";
import { runBench } from "./bench.ts";
import { asJson, roughWorld } from "./worlds.ts";

test("twenty-five rough worlds: every call, reason, session, figure and total the same", () => {
  const s = compareRough(25, 5001);
  assert.deepEqual(s.different, []);
  assert.equal(s.calls, 1500);
  for (const k of ["bought", "could not be bought", "refused", "open"]) assert.ok(s.states[k] > 0, k);
  for (const k of ["ended", "sold late", "stop", "stop at the open", "target", "time"]) assert.ok(s.exits[k] > 0, k);
  assert.ok(s.withLike > 0);
});

test("a planted mistake in either program is seen: a cost forgotten, a day out, a refused call let in", () => {
  const { world, calls } = roughWorld(5002), one = runBench(world, calls), [two] = second([asJson(world, calls)]), i = one.calls.findIndex((c) => c.state === "bought"), j = one.calls.findIndex((c) => c.state === "refused");
  assert.deepEqual(differences(one, two), []);
  const wrong = (k: number, x: object) => ({ ...one, calls: one.calls.map((c, n) => (n === k ? { ...c, ...x } : c)) });
  assert.equal(differences(wrong(i, { after: one.calls[i].before }), two).length, 1);
  assert.equal(differences(wrong(i, { e: (one.calls[i].e as number) + 1 }), two).length, 1);
  assert.ok(differences(wrong(j, { state: "bought", why: null }), two).length >= 2);
});
