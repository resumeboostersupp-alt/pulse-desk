// The whole-register false-discovery count (2026-12-14-m6-register-wide-fdr): the pure computation and the ledger word.
//
//   node --experimental-strip-types --test src/lib/m6-register-fdr.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { binomTail, compute } from "../../scripts/m6-register-fdr.mjs";
import { bh, holm } from "../../scripts/edge-ledger.mjs";
import { withRegisterCorrection } from "./test-ledger.ts";
import { m6RegisterFdr } from "./m6-register-fdr-results.ts";

test("every tried idea outside the edge family is one cell at p = 1; withdrawn, void and descriptive entries are not", () => {
  const entries = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
  const verdicts = new Map([["a", "passed"], ["b", "passed"], ["c", "did not pass"], ["d", "withdrawn"], ["e", "descriptive record"]]);
  const edge = [{ registerId: "a", label: "a1", p: 0.0001 }, { registerId: "a", label: "a2", p: 0.5 }];
  const out = compute(entries, verdicts, edge, bh, holm);
  assert.equal(out.m, 4, "a1, a2, b at 1, c at 1");
  assert.equal(out.judged, 3);
  assert.equal(out.passes, 2);
  assert.deepEqual(out.perEntry.map((x) => [x.registerId, x.word]), [["a", "survives the whole-register correction"], ["b", "no readable p"]]);
  assert.ok(Math.abs(binomTail(1, 2, 0.5) - 0.75) < 1e-12);
});

test("the ledger word shows only while the raw verdict is the one counted", async () => {
  const e = m6RegisterFdr.perEntry[0];
  const same = await withRegisterCorrection({ registerId: e.registerId, verdict: e.raw, said: "x" });
  assert.match(same.said ?? "", /whole-register false-discovery correction/);
  const moved = await withRegisterCorrection({ registerId: e.registerId, verdict: e.raw === "passed" ? "passed in part" : "passed", said: "x" });
  assert.equal(moved.said, "x");
  const failed = await withRegisterCorrection({ registerId: e.registerId, verdict: "did not pass", said: "x" });
  assert.equal(failed.said, "x");
});
