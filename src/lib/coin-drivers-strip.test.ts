// charts-d / tabs1-review: the Crypto rows' seven driver chips become one summary cell with a legend.
//
//   node --experimental-strip-types --test src/lib/coin-drivers-strip.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { stripSummary, type StripItem } from "./coin-drivers.ts";

const item = (id: string, tone: StripItem["tone"], label = id): StripItem => ({ id, label, tone, title: id });

test("stripSummary: counts the read drivers by tone, keeps the combo apart", () => {
  const s = stripSummary([item("spot", "up"), item("network", "down"), item("liquidity", "flat"), item("derivatives", "missing"), item("macro", "up"), item("sentiment", "flat"), item("combo", "flat", "Combo 1/3")]);
  assert.deepEqual({ up: s.up, down: s.down, flat: s.flat, read: s.read, of: s.of }, { up: 2, down: 1, flat: 2, read: 5, of: 6 });
  assert.equal(s.combo, "Combo 1/3");
  assert.equal(s.text, "2 up · 1 down · 2 flat (5 of 6 read)");
});

test("stripSummary: nothing read, and a missing combo", () => {
  const s = stripSummary([item("spot", "missing"), item("combo", "missing", "Combo –")]);
  assert.equal(s.text, "none of 1 read");
  assert.equal(s.combo, null);
  assert.equal(stripSummary([]).text, "none read");
});
