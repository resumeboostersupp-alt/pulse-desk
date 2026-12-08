//   node --experimental-strip-types --test src/components/ui/data-table-sort.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { blankCell, nextSort, rowAfterKey, sortRows, windowRange } from "./data-table-sort.ts";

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

test("windowing draws the rows in view plus a margin, never past either end", () => {
  assert.deepEqual(windowRange(0, 600, 30, 1000, 10), { start: 0, end: 31 });
  assert.deepEqual(windowRange(3000, 600, 30, 1000, 10), { start: 90, end: 131 });
  assert.deepEqual(windowRange(1e9, 600, 30, 1000, 10), { start: 1000, end: 1000 });
  assert.deepEqual(windowRange(0, 600, 0, 5), { start: 0, end: 5 }, "no row height yet: draw all");
});

test("keyboard rows: j/k and arrows move one, Home/End jump, other keys do nothing", () => {
  assert.equal(rowAfterKey("j", -1, 5), 0, "the first press lands on the first row");
  assert.equal(rowAfterKey("j", 4, 5), 4);
  assert.equal(rowAfterKey("k", 0, 5), 0);
  assert.equal(rowAfterKey("ArrowUp", 3, 5), 2);
  assert.equal(rowAfterKey("End", 0, 5), 4);
  assert.equal(rowAfterKey("x", 0, 5), null);
  assert.equal(rowAfterKey("j", 0, 0), null);
});

test("blank cells", () => {
  for (const v of [null, undefined, "", " – ", "—", "-", "n/a", Number.NaN, false]) assert.ok(blankCell(v), String(v));
  for (const v of [0, "0", "x", "−1.2%"]) assert.ok(!blankCell(v), String(v));
});
