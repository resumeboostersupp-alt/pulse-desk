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

test("V1: the stock page's market value and P/E are on the price's share basis after a split", async () => {
  const { valuation } = await import("./outside/sec-facts.ts");
  type F = import("./outside/sec-facts.ts").Fundamentals;
  // 10 million shares on the 2026-10-25 cover page, profit a share 7.40 over the twelve months, newest report filed
  // 2026-11-01. A 2-for-1 on 2026-12-01 and a price of 15 after it (30 before). True: 20 million shares x 15 = 300
  // million (not 150 million); P/E = 15 / (7.40 / 2) = 4.05 (not 2.03). Sales 740 million: P/S = 300 / 740.
  const f = { entity: null, quarters: [], years: [], tags: {}, filed: "2026-11-01", shares: { value: 10e6, asOf: "2026-10-25", basis: "cover page" },
    ttm: { end: "2026-09-30", basis: "four quarters", revenue: 740e6, netIncome: 74e6, eps: 7.4, operatingCashFlow: null, freeCashFlow: 148e6 },
    latest: { end: "2026-09-30", cash: 50e6, totalDebt: 100e6, netDebt: 50e6, equity: 200e6, totalAssets: 500e6 } } as unknown as F;
  const v = valuation(f, 15, [{ day: "2026-12-01", ratio: 2 }], "2026-12-19");
  assert.ok(Math.abs((v.marketValue ?? 0) - 300e6) < 1, `market value ${v.marketValue}`);
  assert.ok(Math.abs((v.priceToEarnings.value ?? 0) - 15 / 3.7) < 1e-9, `P/E ${v.priceToEarnings.value}`);
  assert.ok(Math.abs((v.priceToSales.value ?? 0) - 300 / 740) < 1e-9);
  // A split already in the count (dated before the cover page) changes nothing.
  const w = valuation(f, 30, [{ day: "2026-01-05", ratio: 2 }], "2026-12-19");
  assert.ok(Math.abs((w.marketValue ?? 0) - 300e6) < 1 && Math.abs((w.priceToEarnings.value ?? 0) - 30 / 7.4) < 1e-9);
});

test("F1: the Undervalued method text says the Z line the rule uses (1.81), not a 'safe' Z", async () => {
  const { METHOD_WORDS } = await import("./value/score.ts");
  const gate = METHOD_WORDS.find((w) => w.startsWith("Quality gate"))!;
  assert.ok(!/safe Z/.test(gate), gate);
  assert.match(gate, /Z of 1\.81 or more/);
});

test("G2: empty shares per column, amber when a share jumps 20 points over the last week's median", async () => {
  const { judgeNulls, nullSql, nullWords } = await import("./data-status/registry.ts");
  const np = { from: "from t where at > now() - interval '1 day'", columns: ["volume", "close"], window: "the last day" };
  assert.match(nullSql(np), /^select count\(\*\)::int as n, count\(\*\) filter \(where volume is null or volume::text in \('', '\[\]', '\{\}'\)\)::int as "volume", .* from t where/);
  // 200 rows, 80 without a volume (40%), none without a close. Earlier checks: 5%, 10%, 6% (median 6%): 40 - 6 = 34 points.
  const hist = [0.05, 0.1, 0.06].map((v) => ({ n: 190, window: "the last day", shares: { volume: v, close: 0 } }));
  const j = judgeNulls(np, { n: 200, volume: 80, close: 0 }, hist);
  assert.deepEqual(j.shares, { n: 200, window: "the last day", shares: { volume: 0.4, close: 0 } });
  assert.deepEqual(j.findings, [{ id: "empty-volume", level: "amber", bad: 80, text: "of 200 rows (the last day) have no volume: 40%, usually 6%" }]);
  // 25 points over a 6% median with only two earlier checks: no amber (three needed); 19 points: no amber.
  assert.equal(judgeNulls(np, { n: 200, volume: 62, close: 0 }, hist.slice(0, 2)).findings.length, 0);
  assert.equal(judgeNulls(np, { n: 200, volume: 50, close: 0 }, hist).findings.length, 0); // 25% - 6% = 19 points
  // Too few rows (29) to judge.
  assert.equal(judgeNulls(np, { n: 29, volume: 29, close: 0 }, hist).findings.length, 0);
  assert.equal(nullWords(j.shares), "Empty in the 200 rows of the last day: volume 40%, close 0%");
});
