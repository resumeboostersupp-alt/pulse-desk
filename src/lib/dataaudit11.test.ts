// dataaudit11: formula and display audit (2026-12-19). Each test was run on the base first and failed there.
// Every expected figure is worked by hand in the comment beside it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { badRunDays, cleanAdjusted, olderBars, type Bar } from "./marketstack.ts";
import { foreignListing, msSeries } from "./catalysts5/export.server.ts";

const bar = (day: string, close: number, splitFactor = 1): Bar => ({ symbol: "X", day, open: null, high: null, low: null, close, volume: null, adjClose: null, splitFactor, dividend: 0, exchange: null, currency: null });

test("M2: another listing's stretch inside a series is left out, a real move stays", () => {
  // WEX's shape on the store: about 150, then three sessions near 5,000 (33x), then back to 157 (157 / 151 = 1.04).
  const wex = [["2026-02-23", 150], ["2026-02-24", 151], ["2026-02-25", 5010], ["2026-02-26", 5023], ["2026-02-27", 5037], ["2026-03-02", 157], ["2026-03-03", 158]] as const;
  assert.deepEqual([...badRunDays(wex.map(([day, close]) => ({ day, close })))], ["2026-02-25", "2026-02-26", "2026-02-27"]);
  // One London day in pence read as pounds: 3,000 -> 30 (a hundredth) -> 3,010.
  assert.deepEqual([...badRunDays([{ day: "a", close: 3000 }, { day: "b", close: 30 }, { day: "c", close: 3010 }])], ["b"]);
  // A real 6x move that holds: nothing dropped.
  assert.equal(badRunDays([{ day: "a", close: 10 }, { day: "b", close: 60 }, { day: "c", close: 61 }, { day: "d", close: 62 }]).size, 0);
  // A 2x day on a small stock (under the 5x step): nothing dropped.
  assert.equal(badRunDays([{ day: "a", close: 1 }, { day: "b", close: 2 }, { day: "c", close: 1 }]).size, 0);
});

test("M2: the long chart's older bars and the cleaned series skip the stretch", () => {
  const bars = [bar("2010-01-04", 150), bar("2010-01-05", 5000), bar("2010-01-06", 152), bar("2010-01-07", 153)];
  assert.deepEqual(olderBars(bars, "2011-01-01").map((b) => b.c), [150, 152, 153]);
  assert.deepEqual(cleanAdjusted(bars).map((r) => r.day), ["2010-01-04", "2010-01-06", "2010-01-07"]);
});

test("M1: the export's closes are on one share basis (traded close over later splits), never adj_close on some rows only", () => {
  // AVGO's shape: traded 1,700 and 1,706 before a 10-for-1 effective 2024-07-15, 171.4 after; the store's adj_close is
  // present only on the later rows. Today's basis: 1,700 / 10 = 170, 1,706 / 10 = 170.6, 171.4. Volume 1,000 before the
  // split is 10,000 shares on today's basis.
  const s = msSeries({ d: ["2024-07-11", "2024-07-12", "2024-07-15"], c: [1700, 1706, 171.4], vol: [1000, 1000, 9000], sf: [1, 1, 10] });
  assert.deepEqual(s.c, [170, 170.6, 171.4]);
  assert.deepEqual(s.v, [10000, 10000, 9000]);
  // No step of 10x anywhere: the largest day-to-day ratio is 171.4 / 170.6 = 1.0047.
  const worst = Math.max(...s.c.slice(1).map((c, i) => Math.max(c / s.c[i], s.c[i] / c)));
  assert.ok(worst < 1.01, `worst step ${worst}`);
});

test("M3: foreign listings are marked in the export, US class shares are not", () => {
  assert.equal(foreignListing("EQNR.XOSL"), true);
  assert.equal(foreignListing("0005.XHKG"), true);
  assert.equal(foreignListing("ALV.XETRA"), true);
  assert.equal(foreignListing("BRK.B"), false);
  assert.equal(foreignListing("BIII.U"), false);
  assert.equal(foreignListing("AAPL"), false);
});
