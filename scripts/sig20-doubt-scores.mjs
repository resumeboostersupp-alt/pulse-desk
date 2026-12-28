// The quality and value scores with doubtful rows left out (scripts/buys2.mjs), on made-up companies. The checks are
// tested in src/lib/sig20/doubt.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { doubtfulRows, scores } from "./buys2.mjs";

const ENDS = ["2024-03-31", "2024-06-30", "2024-09-30", "2024-12-31", "2025-03-31"];

test("a figure whose newest row is doubtful is not known, no older row stands in, and the registered scores do not move", () => {
  const names = Array.from({ length: 6 }, (_, i) => `M${i}`);
  const fig = (end, i, sales) => ({ xbrl_end: end, gross_prof: i, accruals: -i, asset_growth: -i, share_chg_12m: -i, fscore: i, ttm_ni: i + 1, ttm_cfo: i + 1, ttm_rev: sales, equity: i + 1, shares_out: 1000, shares_at: "2024-01-01" });
  const figs = new Map(names.map((id, i) => [id, ENDS.map((end, k) => [100 + 60 * k, fig(end, i, i === 5 && k === 3 ? 10 : 100 + i), end])]));
  const D = { figs, splits: new Map() }, d = { m: 285, day: "2025-02-20", names: names.map((id) => ({ id, t: 0, s: { c: [10] } })) };
  const { marks, companies, byYear } = doubtfulRows(D);
  assert.deepEqual([companies, byYear.map((y) => [y.year, y.rows, y.doubtful])], [1, [["2024", 24, 1], ["2025", 6, 0]]]);
  const was = scores(D, d), now = scores(D, d, { doubt: marks });
  assert.ok(was.quality[5] != null && was.value[5] != null);
  assert.deepEqual([now.quality[5], now.value[5]], [null, null]);
  assert.ok(now.quality.slice(0, 5).every((x) => x != null));
  assert.deepEqual(scores(D, d), was);
});
