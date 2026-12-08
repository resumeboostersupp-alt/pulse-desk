//   node --experimental-strip-types --test src/components/ui/data-table-sort.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { nextSort, sortRows } from "./data-table-sort.ts";

const rows = [
  { s: "B", v: 2 },
  { s: "a", v: null },
  { s: "C", v: 10 },
  { s: "d", v: Number.NaN },
  { s: "E", v: 2 },
];

test("numbers sort both ways; missing values sink either way", () => {
  assert.deepEqual(sortRows(rows, (r) => r.v, "desc").map((r) => r.s), ["C", "B", "E", "a", "d"]);
  assert.deepEqual(sortRows(rows, (r) => r.v, "asc").map((r) => r.s), ["B", "E", "C", "a", "d"]);
});

test("text sorts without case and with numbers in order", () => {
  const names = [{ n: "item 10" }, { n: "Item 2" }, { n: "apple" }, { n: "" }];
  assert.deepEqual(sortRows(names, (r) => r.n, "asc").map((r) => r.n), ["apple", "Item 2", "item 10", ""]);
});

test("ties keep their order and the input is not changed", () => {
  const before = rows.map((r) => r.s).join();
  sortRows(rows, (r) => r.v, "asc");
  assert.equal(rows.map((r) => r.s).join(), before);
});

test("pressing a header: new numeric column starts high-first, text A-first, same column flips", () => {
  assert.deepEqual(nextSort(null, "chg", true), { key: "chg", dir: "desc" });
  assert.deepEqual(nextSort(null, "name", false), { key: "name", dir: "asc" });
  assert.deepEqual(nextSort({ key: "chg", dir: "desc" }, "chg", true), { key: "chg", dir: "asc" });
  assert.deepEqual(nextSort({ key: "chg", dir: "asc" }, "name", false), { key: "name", dir: "asc" });
});
