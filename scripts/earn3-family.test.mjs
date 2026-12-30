// earn3: both studies' cells are one family; a file of another run, or a missing cell, is refused.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { family, ID, sameMethod } from "./earn3-family.mjs";

const run = (f) => ({ ...JSON.parse(readFileSync(new URL(`../research/rise/${f}`, import.meta.url), "utf8")), registerId: ID }), a = run("round3-results.json"), b = run("round4-results.json");

test("252 questions in one family: a word can only get harder to reach than with each study's own cells", () => {
  const cells = family(a, b, new Array(900).fill(1)), alone = family(a, b, []);
  assert.equal(cells.length, 126);
  cells.forEach((c, k) => { assert.ok(c.avoid >= alone[k].avoid - 1e-12); assert.equal(c.overLike, [...a.cells, ...b.cells][k].overLike); });
  assert.throws(() => family({ ...a, registerId: "2026-12-30-rise3-after-results" }, b, []), /a file of/);
  assert.throws(() => family({ ...a, cells: a.cells.slice(1) }, b, []), /125 cells/);
});

test("the check on the method: within 2 in 100 events of the first runs, kind by kind", () => {
  const first = [...a.cells, ...b.cells];
  assert.deepEqual(sameMethod(first, first).map((x) => x.within), new Array(8).fill(true));
  const fewer = first.map((c) => (c.kind === "chiefs" ? { ...c, n: Math.round(c.n * 0.97) } : c));
  assert.deepEqual(sameMethod(fewer, first).filter((x) => !x.within).map((x) => x.what), ["chiefs"]);
});
