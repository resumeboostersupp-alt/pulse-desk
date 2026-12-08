import { test } from "node:test";
import assert from "node:assert/strict";
import { sameColumns } from "./same-columns.ts";

const heads = ["Name", "Price", "Answer", "Trust"];
const row = (name: string, price: string, answer = "Can't tell", trust = "Untested") => [name, price, answer, trust];

test("a column with one value on every row is found once, with its header and value", () => {
  const rows = [row("A", "1"), row("B", "2"), row("C", "3"), row("D", "4")];
  assert.deepEqual(sameColumns(heads, rows), [
    { index: 2, head: "Answer", value: "Can't tell" },
    { index: 3, head: "Trust", value: "Untested" },
  ]);
});

test("one differing row keeps the column on the rows", () => {
  const rows = [row("A", "1"), row("B", "2"), row("C", "3", "Up"), row("D", "4")];
  assert.deepEqual(sameColumns(heads, rows).map((c) => c.head), ["Trust"]);
});

test("a failed test is never folded off its rows", () => {
  const rows = [row("A", "1", "x", "Failed"), row("B", "2", "y", "Failed"), row("C", "3", "z", "Failed"), row("D", "4", "w", "Failed")];
  assert.deepEqual(sameColumns(heads, rows), []);
});

test("an empty column reads 'none yet'; the name column and short tables are left alone", () => {
  const rows = [row("A", "–"), row("A", "–"), row("A", "–"), row("A", "–")].map((r, i) => [r[0], r[1], `x${i}`, `y${i}`]);
  assert.deepEqual(sameColumns(heads, rows), [{ index: 1, head: "Price", value: "none yet" }]);
  // UI round 5: an empty column is hidden from two rows up; a short table's other same-valued columns stay.
  assert.deepEqual(sameColumns(heads, rows.slice(0, 3)), [{ index: 1, head: "Price", value: "none yet" }]);
  assert.deepEqual(sameColumns(heads, [row("A", "1"), row("B", "2"), row("C", "3")]), [], "a short table's same answers stay on the rows");
  assert.deepEqual(sameColumns(heads, rows.slice(0, 1)), []);
});

test("rows that span the table are skipped, and at least one figure column always stays", () => {
  const rows = [row("A", "1", "u", "t"), row("B", "1", "u", "t"), row("C", "1", "u", "t"), row("D", "1", "u", "t"), ["a note across the table"]];
  const found = sameColumns(heads, rows);
  assert.equal(found.length, 2);
  assert.ok(found.every((c) => c.index > 0));
});
