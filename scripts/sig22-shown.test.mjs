// sig22 part c: the figures the pages show are the stored results', not typed text.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { OUT, shownFigures } from "./sig22-shown.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
test("shown-figures.ts is what its script writes from the stored results", () => {
  const results = JSON.parse(read("research/sig22/results.json"));
  assert.equal(read(OUT), shownFigures(results), "run: node scripts/sig22-shown.mjs");
  results.cells.find((c) => c.market === "coins" && c.rule === "shown").grows.follow += 0.01;
  assert.notEqual(read(OUT), shownFigures(results), "a changed figure is seen");
});
