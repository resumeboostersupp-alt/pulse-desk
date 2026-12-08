//   node --experimental-strip-types --test src/lib/table-columns.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { allBlank, isBlank } from "./table-columns.ts";

test("blank values: missing, NaN, Infinity, empty text; zero is a value", () => {
  for (const v of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, "", "  "]) assert.equal(isBlank(v), true, String(v));
  for (const v of [0, -0.5, "0", "–x"]) assert.equal(isBlank(v), false, String(v));
});

test("a column is hidden only when every row is blank, and never on an empty table", () => {
  // Today's board scoreboard, live 2026-12-08: 56 forward tests, none graded, so hit rate and baseline were "–" on all 56.
  const rows = Array.from({ length: 56 }, (_, i) => ({ id: i, hitRate: null as number | null, graded: i % 3 ? null : 0 }));
  assert.equal(allBlank(rows, (r) => r.hitRate), true);
  assert.equal(allBlank(rows, (r) => r.graded), false, "a zero count is shown");
  rows[40].hitRate = 0.52;
  assert.equal(allBlank(rows, (r) => r.hitRate), false, "one graded test brings the column back");
  assert.equal(allBlank([], (r: { a: number }) => r.a), false);
  assert.equal(allBlank(null, (r: { a: number }) => r.a), false);
});
