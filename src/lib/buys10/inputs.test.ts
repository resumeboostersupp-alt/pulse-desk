// buys10: the checks on the stored company figures. node --experimental-strip-types --test src/lib/buys10/inputs.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { HISTORY_KEYS, type HistoryRow } from "../filings/history.ts";
import * as I from "./inputs.ts";

const row = (filed: string, end: string, at: string | null, v: Partial<Record<(typeof HISTORY_KEYS)[number], number>>): HistoryRow => [filed, end, at, HISTORY_KEYS.map((k) => v[k] ?? null)];

test("a clean company raises nothing", () => {
  const f = I.rowFlags([row("2020-05-01", "2020-03-31", "2020-04-25", { shares_out: 100, ttm_rev: 10, share_chg_12m: 0.01 }), row("2020-08-01", "2020-06-30", "2020-07-25", { shares_out: 101, ttm_rev: 11 })], []);
  assert.deepEqual(f, { ...I.NO_FLAGS, rows: 2, sharesRows: 2, shareChangeRows: 1, salesRows: 2 });
});

test("each fault is counted once: a period after its filing, old periods and share counts, thousands filed as dollars, a figure filed again", () => {
  const f = I.rowFlags([
    row("2020-05-01", "2020-06-30", null, { ttm_rev: 5e9 }),
    row("2021-05-01", "2020-03-31", "2012-01-01", { ttm_rev: 5e6, shares_out: 100 }),
    row("2021-05-02", "2020-03-31", "2012-01-01", { ttm_rev: 5.2e6, shares_out: 100 }),
  ], []);
  assert.deepEqual([f.endAfterFiled, f.oldPeriod, f.oldShares, f.unitJump, f.refiled], [1, 2, 2, 1, 1]);
});

test("a stored split explains a jump in the share count, and is found inside the yearly share change", () => {
  const rows = [row("2020-05-01", "2020-03-31", "2020-04-25", { shares_out: 100, share_chg_12m: 0 }), row("2020-11-01", "2020-09-30", "2020-10-25", { shares_out: 404, share_chg_12m: Math.log(4.04) })];
  const split: I.Split[] = [["2020-08-31", 4]];
  assert.deepEqual([I.rowFlags(rows, []).shareJump, I.rowFlags(rows, split).shareJump, I.rowFlags(rows, split).splitInShareChange], [1, 0, 1]);
  assert.ok(Math.abs(I.splitFreeShareChange(Math.log(4.04), "2020-10-25", split) - Math.log(1.01)) < 1e-9);
  assert.equal(I.splitFreeShareChange(0.02, "2022-10-25", split), 0.02);
  assert.deepEqual([I.earlyMonthEnd("2023-01-01"), I.earlyMonthEnd("2023-01-28")], [true, false]);
});

test("sales below the year's own operating cash or profit are only part of the sales; a loss says nothing", () => {
  assert.equal(I.salesTooSmall(8.5e8, 5.7e9, 3.4e9), true);
  assert.equal(I.salesTooSmall(1e9, -5, 2e9), true);
  assert.equal(I.salesTooSmall(1e6, -5e8, -4e8), false);
  assert.equal(I.salesTooSmall(null, 5, 5), false);
  assert.equal(I.rowFlags([row("2020-02-01", "2019-12-31", "2019-12-31", { shares_out: -8000, ttm_rev: 1, ttm_cfo: 5 })], []).noShares, 1);
});
