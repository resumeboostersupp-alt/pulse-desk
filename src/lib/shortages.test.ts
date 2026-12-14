// Potential shortages: the fixed scales, the level rule, the reason line, the curve log and the forward rows. Pure.
//   node --experimental-strip-types --test src/lib/shortages.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LEVEL_CUTS, MAX_AGE_DAYS, PART_WEIGHTS, REGISTER_FORWARD, REGISTER_HISTORY,
  addCurveDay, curveChange, curvePart, curveScore, forwardRows, inventoriesPart, inventoryScore, levelChanges, levelOf, meatPart, missingPart, partsFor,
  positioningPart, pricePart, priceScore, productionScore, rankRows, reliancePart, relianceScore, rollYieldPct, rowFor, shockScore, shocksPart, stocksToUsePart, stocksToUseScore,
  topShareOf, weatherPart, weatherScore, type MarketInputs, type Part,
} from "./shortages.ts";
import { COMMODITIES, type Curve } from "./outside/commodities.ts";
import { parseWasde } from "./outside/commodity-supply.ts";

const NOW = Date.parse("2026-12-12T15:00:00Z");
const stock = { date: "2026-12-04", value: 420_000, avg5: 447_000, min5: 425_000, max5: 470_000, years5: "2021–2025", weekChange: -1200 };
const curve = (roll12: number | null, frontToNext = -0.01): Curve => ({
  points: [
    { symbol: "CLF27.NYM", label: "Jan 2027", price: 70, date: "2026-12-11", month: "2027-01" },
    { symbol: "CLG27.NYM", label: "Feb 2027", price: 70 * (1 + frontToNext), date: "2026-12-11", month: "2027-02" },
  ],
  frontToNext, frontToFar: frontToNext * 3, shape: frontToNext < 0 ? "backwardation" : "contango",
  far12: roll12 == null ? null : { symbol: "CLF28.NYM", label: "Jan 2028", price: 64, date: "2026-12-11", month: "2028-01" }, roll12,
});
const changes = (place52: number, m1: number | null) => ({ price: 70, lastAt: Date.parse("2026-12-11T20:00:00Z"), d1: 0, w1: 0, m1, y1: 0, lo52: 55, hi52: 80, place52, closes: 500 });

test("the scales are the ones written down: each fixed point of each part", () => {
  assert.equal(inventoryScore(0), 50);
  assert.equal(inventoryScore(-12.5), 100);
  assert.equal(inventoryScore(12.5), 0);
  assert.equal(inventoryScore(-30), 100, "clamped");
  assert.equal(stocksToUseScore(-40), 100);
  assert.equal(stocksToUseScore(40), 0);
  assert.equal(productionScore(-10), 100);
  assert.equal(curveScore(20), 100);
  assert.equal(curveScore(-20), 0);
  assert.equal(curveScore(0, 25), 60, "the change moves it by at most 10");
  assert.equal(curveScore(0, -4), 46);
  assert.equal(priceScore(1, 0.2), 100);
  assert.equal(priceScore(0.5, null), 50);
  assert.equal(priceScore(0, -0.2), 0);
  assert.equal(shockScore(0, false), 50);
  assert.equal(shockScore(4, true), 85);
  assert.equal(shockScore(-12, false), 0);
  assert.equal(weatherScore(30, 0), 50);
  assert.equal(weatherScore(40, 5), 70);
  assert.equal(relianceScore(100, 60, true), 90);
  assert.equal(relianceScore(null, null, true), null);
  assert.equal(topShareOf("China (about 270,000 of 390,000 tons mined in 2025, 69%)"), 69);
  assert.equal(topShareOf("Australia"), null);
  assert.deepEqual(PART_WEIGHTS, { inventories: 30, stocksToUse: 30, curve: 25, price: 15, positioning: 10, shocks: 15, weather: 5, reliance: 20 });
  assert.deepEqual(LEVEL_CUTS, { tightening: 55, tight: 65, shortage: 75 });
  assert.deepEqual([54.9, 55, 64.9, 65, 74.9, 75].map(levelOf), ["Normal", "Tightening", "Tightening", "Tight", "Tight", "Shortage signals"]);
});

test("inventories: the figure, its date and source, and days of supply averaged in", () => {
  const p = inventoriesPart(NOW, "US crude stocks", stock, { date: "2026-12-04", value: 24.6, avg5: 26.44 });
  // stocks −6.04% → 74.2; days −6.96% → 77.8; mean 76.0
  assert.equal(p.score, 76);
  assert.equal(p.source, "EIA weekly");
  assert.equal(p.asOf, "2026-12-04");
  assert.equal(p.ageDays, 8);
  assert.equal(p.stale, false);
  assert.match(p.detail, /420\.0 M bbl, 6\.0% below the 2021–2025 average for this week; below every one of those five years; 24\.6 days of supply against 26\.4 \(−7\.0%\)/);
  assert.equal(p.clause, "US crude stocks are 6.0% below the five-year average for this week and cover 24.6 days of use against a usual 26.4");
  assert.equal(inventoriesPart(NOW, "US crude stocks", stock, null).clause, "US crude stocks are 6.0% below the five-year average for this week");
  const alone = inventoriesPart(NOW, "US crude stocks", stock, null);
  assert.equal(alone.score, 74.2);
  const old = inventoriesPart(NOW, "US crude stocks", { ...stock, date: "2026-11-13" }, null);
  assert.equal(old.stale, true, "29 days old is past the 16-day rule");
  assert.equal(inventoriesPart(NOW, "US crude stocks", { ...stock, avg5: null }, null).score, null);
});

test("stocks-to-use from the real WASDE fixture: this month's projection against the two years before", () => {
  const w = parseWasde(readFileSync(new URL("./__fixtures__/commodities/wasde-us.txt", import.meta.url), "utf8"));
  assert.ok(w);
  const corn = w.sheets.find((s) => s.id === "corn");
  assert.ok(corn);
  const p = stocksToUsePart(NOW, corn, "2026-11-10");
  const cols = corn.cols.filter((c) => c.stocksToUse != null);
  const cur = cols[cols.length - 1].stocksToUse as number;
  const prior = cols.filter((c) => !c.label.startsWith(cols[cols.length - 1].label.slice(0, 7)));
  assert.ok(prior.length >= 1 && prior.length <= 2, `prior years ${prior.map((c) => c.label)}`);
  const mean = prior.reduce((s, c) => s + (c.stocksToUse as number), 0) / prior.length;
  assert.equal(p.score, Math.round(Math.min(100, Math.max(0, 50 - 1.25 * (cur / mean - 1) * 100)) * 10) / 10);
  assert.equal(p.source, "USDA WASDE");
  assert.match(p.detail, /^US corn ending stocks are projected at \d+\.\d% of use for \d{4}\/\d{2}, \d+% (below|above) the mean of /);
  const beef = meatPart(NOW, w.meats.find((m) => m.id === "beef"), "2026-11-10");
  assert.ok(beef.score != null);
  assert.match(beef.figure, /production vs the year before$/);
});

test("the curve: a year-out roll yield, else the next month annualised; the change waits for 20 sessions", () => {
  assert.deepEqual(rollYieldPct(curve(0.08)), { pct: 8, basis: "year" });
  const next = rollYieldPct(curve(null, -0.01));
  assert.equal(next?.basis, "next");
  assert.ok(Math.abs((next?.pct ?? 0) - 12.12) < 0.01, "1% a month below = about 12.1% a year of backwardation");
  assert.equal(rollYieldPct({ points: [], frontToNext: null, roll12: null }), null);
  const p = curvePart(NOW, curve(0.08), null, 3);
  assert.equal(p.score, 70);
  assert.match(p.detail, /Jan 2027 is above Jan 2028 by 8\.0% a year; change over 20 sessions: collecting \(3 of 20 sessions kept\)/);
  assert.match(p.clause, /backwardated by 8\.0% a year/);
  const moved = curvePart(NOW, curve(0.08), { points: 4.5, sessions: 20, from: "2026-11-12" }, 25);
  assert.equal(moved.score, 74.5);
  assert.match(curvePart(NOW, curve(-0.05, 0.004), null, 0).clause, /in contango by 5\.0% a year/);
});

test("the curve log keeps one figure a close date and gives the 20-session change only when it has 21", () => {
  let log = {};
  for (let i = 0; i < 21; i++) {
    const day = new Date(Date.parse("2026-11-02T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10);
    const c = curve(0.02 + i * 0.001);
    c.points[0].date = day;
    log = addCurveDay(log, { CL: c });
    if (i === 19) assert.deepEqual(curveChange(log, "CL"), { change: null, logged: 19 });
  }
  const again = addCurveDay(log, { CL: { ...curve(0.04), points: [{ ...curve(0.04).points[0], date: "2026-11-22" }, curve(0.04).points[1]] } });
  assert.deepEqual(Object.keys(again), Object.keys(log), "the same close date is not a new session");
  assert.deepEqual(curveChange(log, "CL"), { change: { points: 2, sessions: 20, from: "2026-11-02" }, logged: 20 });
  assert.deepEqual(curveChange(log, "NG"), { change: null, logged: 0 });
});

const parts = (over: Partial<MarketInputs> = {}): Part[] =>
  partsFor(COMMODITIES[0], {
    now: NOW, changes: changes(0.9, 0.08), curve: curve(0.08), curveChange: null, curveLogged: 0,
    cot: { code: "067651", date: "2026-12-08", openInterest: 2_000_000, mmNet: 250_000, mmNetShare: 0.125, mmChange: 12_000, mmPercentile: 0.9, prodNet: null, prodChange: null, swapNet: null, weeks: 157, firstDate: "2023-12-05" },
    petroleum: { crude: { ...stock, yearAgo: null, vsAvg5: null, vsYear: null, fourWeekChange: null, recent: [] } }, daysOfSupply: null, gas: null, sheets: null, meats: null, wasdeDate: null, drought: null,
    shocks: { week: 6, relief7: 1, surge: false, rules: [{ id: "chokepoint", label: "shipping chokepoint or attack", n: 4 }], lastRun: "2026-12-12T14:00:00Z" },
    ...over,
  });

test("a row: weighted mean of the fresh parts, the level, a one-sentence reason from the two strongest, what would ease it", () => {
  const row = rowFor("CL", "WTI crude oil", "Energy", parts());
  // inventories 74.2 x30, curve 70 x25, price 80 x15, positioning 90 x10, shocks 75 x15 → 7201/95 = 75.8
  assert.equal(row.score, 75.8);
  assert.equal(row.level, "Shortage signals");
  assert.equal(row.read, 5);
  assert.equal(row.of, 5, "crude is not a weather market");
  assert.equal(row.reason, "US crude stocks are 6.0% below the five-year average for this week and the curve is backwardated by 8.0% a year (buyers pay more for prompt supply).");
  assert.equal(row.ease, "Stock builds back toward the five-year average in the next weekly report; the front month losing its premium over later months.");
  assert.equal(row.oldestDays, 8);
  assert.equal(row.physical, true);
  assert.equal(rowFor("X", "X", "Metals", parts().slice(1)).physical, false, "no stock figure: read from market prices and headlines alone");
  const low = positioningPart(NOW, { code: "1", date: "2026-12-08", openInterest: 1, mmNet: -5, mmNetShare: 0, mmChange: 0, mmPercentile: 0.06, prodNet: null, prodChange: null, swapNet: null, weeks: 157, firstDate: "" });
  assert.equal(low.clause, "funds hold a smaller net position than in 94% of the last 3 years' weeks");
});

test("the level rule: too little read gives no level; price and positioning alone cannot read above Tightening; stale parts drop out", () => {
  const two = rowFor("X", "X", "Metals", [pricePart(NOW, changes(1, 0.2)), positioningPart(NOW, null), missingPart("inventories", "none")]);
  assert.equal(two.score, 100);
  assert.equal(two.level, null, "one part");
  const market = rowFor("X", "X", "Metals", [pricePart(NOW, changes(1, 0.2)), positioningPart(NOW, parts().find((p) => p.id === "positioning") ? { code: "1", date: "2026-12-08", openInterest: 1, mmNet: 1, mmNetShare: 1, mmChange: 0, mmPercentile: 1, prodNet: null, prodChange: null, swapNet: null, weeks: 157, firstDate: "" } : null), curvePart(NOW, curve(0), null, 0)]);
  assert.ok((market.score as number) >= 65);
  assert.equal(market.level, "Tightening");
  assert.equal(market.capped, true);
  const stale = rowFor("CL", "WTI", "Energy", parts({ petroleum: { crude: { ...stock, date: "2026-10-30", yearAgo: null, vsAvg5: null, vsYear: null, fourWeekChange: null, recent: [] } } }));
  assert.equal(stale.read, 4);
  assert.equal(stale.parts[0].stale, true);
  assert.ok(!stale.reason.includes("crude stocks"), "a stale part is not a reason");
  const calm = rowFor("CL", "WTI", "Energy", parts({ changes: changes(0.2, -0.05), curve: curve(-0.06, 0.005), cot: null, shocks: { week: 0, relief7: 2, surge: false, rules: [], lastRun: "2026-12-12T14:00:00Z" }, petroleum: { crude: { ...stock, value: 470_000, yearAgo: null, vsAvg5: null, vsYear: null, fourWeekChange: null, recent: [] } } }));
  assert.equal(calm.level, "Normal");
  assert.match(calm.reason, /^Nothing read points to tight supply: /);
  assert.equal(calm.ease, "Nothing reads tight, so there is nothing to ease.");
  assert.equal(rowFor("Z", "Z", "Softs", [missingPart("inventories", "none")]).reason, "Nothing fresh is on file for this market.");
});

test("which parts a market has: weather only where the US grows it; a market with no free stock figure says why", () => {
  const corn = partsFor(COMMODITIES.find((c) => c.id === "ZC")!, { now: NOW, changes: null, curve: null, curveChange: null, curveLogged: 0, cot: null, petroleum: null, daysOfSupply: null, gas: null, sheets: null, meats: null, wasdeDate: null, drought: { date: "2026-12-08", d1: 41.2, monthAgoD1: 38 }, shocks: null });
  assert.deepEqual(corn.map((p) => p.id), ["stocksToUse", "curve", "price", "positioning", "shocks", "weather"]);
  assert.equal(corn[5].score, 67.6);
  assert.match(corn[5].detail, /the whole country, not this crop's own area/);
  const gold = partsFor(COMMODITIES.find((c) => c.id === "GC")!, { now: NOW, changes: null, curve: null, curveChange: null, curveLogged: 0, cot: null, petroleum: null, daysOfSupply: null, gas: null, sheets: null, meats: null, wasdeDate: null, drought: null, shocks: null });
  assert.match(gold[0].missing ?? "", /licensed data/);
  const ali = partsFor(COMMODITIES.find((c) => c.id === "ALI")!, { now: NOW, changes: null, curve: null, curveChange: null, curveLogged: 0, cot: null, petroleum: null, daysOfSupply: null, gas: null, sheets: null, meats: null, wasdeDate: null, drought: null, shocks: null });
  assert.match(ali.find((p) => p.id === "positioning")?.missing ?? "", /no row for this contract/);
  const ng = partsFor(COMMODITIES.find((c) => c.id === "NG")!, { now: NOW, changes: null, curve: null, curveChange: null, curveLogged: 0, cot: null, petroleum: null, daysOfSupply: null, gas: { week: "2026-12-04", released: null, avgYears: "2021-2025", total: { name: "Total", value: 3500, netChange: -80, yearAgo: 3700, avg5: 3650, vsAvg5: -0.041, vsYear: -0.054 }, regions: [] }, sheets: null, meats: null, wasdeDate: null, drought: null, shocks: null });
  assert.equal(ng[0].score, 66.4);
  assert.match(ng[0].detail, /US gas in storage 3,500 Bcf, 4\.1% below/);
});

test("minerals: import reliance, the leading producer's share and a control on file, dated", () => {
  const p = reliancePart(NOW, { importPct: 67, importText: "67%", topProducer: "China (about 270,000 of 390,000 tons mined in 2025, 69%)", chinaControl: "China tightened rare-earth export controls in April 2025", otherControl: null, checked: "2026-12-07" });
  assert.equal(p.score, 78);
  assert.match(p.clause, /the US imports 67% of what it uses and China mines 69% of the world's, with an export control on file/);
  assert.equal(p.stale, false);
  assert.ok(MAX_AGE_DAYS.reliance >= 365);
});

test("ranking, the forward rows and level changes", () => {
  const a = rowFor("A", "A", "Energy", parts());
  const b = rowFor("B", "B", "Energy", parts({ changes: changes(0.2, -0.05), curve: curve(-0.06, 0.005) }));
  const c = rowFor("C", "C", "Softs", [pricePart(NOW, changes(1, 0.3))]);
  assert.deepEqual(rankRows([c, b, a]).map((r) => r.id), ["A", "B", "C"], "a row without a level ranks last whatever its score");
  const f = forwardRows("2026-12-14", [a, c], NOW);
  assert.equal(f.length, 2);
  assert.deepEqual(Object.keys(f[0].parts).sort(), ["curve", "inventories", "positioning", "price", "shocks"]);
  assert.equal(f[0].score, a.score);
  assert.equal(f[1].level, null);
  assert.deepEqual(levelChanges([{ id: "A", level: "Tight" }, { id: "B", level: b.level }], [a, b, c], "2026-12-15"), [{ id: "A", name: "A", from: "Tight", to: "Shortage signals", day: "2026-12-15", score: a.score }]);
  assert.equal(shocksPart(NOW, { week: 0, relief7: 0, surge: false, rules: [], lastRun: "2026-12-01T00:00:00Z" }).stale, true, "a headline store that has not run for days is not scored");
  assert.equal(weatherPart(NOW, null).score, null);
  assert.match(REGISTER_HISTORY + REGISTER_FORWARD, /shortage-tightness-history.*shortage-tightness-forward/);
});

test("dataaudit2 W4: a one-month spread is shown as the spread, never multiplied up to a yearly rate", () => {
  // Fixture shape: NG Jan27 3.584 against Feb27 3.132 read "backwardated 173.2% a year".
  const ng = { ...curve(null, 3.132 / 3.584 - 1) };
  const p = curvePart(NOW, ng, null, 0);
  assert.doesNotMatch(p.figure, /a year/, p.figure);
  assert.match(p.figure, /^backwardated 14\.4% to the next month$/);
  assert.doesNotMatch(p.clause, /a year/);
  assert.match(p.detail, /not a yearly rate/);
  // The score is the registered scorer's and is unchanged by the wording (owner decision recorded in the findings).
  assert.equal(p.score, curveScore(rollYieldPct(ng)!.pct, null));
  // A year-out curve still reads per year.
  assert.match(curvePart(NOW, curve(0.08), null, 3).figure, /8\.0% a year/);
});

test("dataaudit2 M15: the positioning figure is a share of the weeks read, not a place in the range", () => {
  const p = positioningPart(NOW, { code: "1", date: "2026-12-08", openInterest: 1, mmNet: 5, mmNetShare: 0, mmChange: 0, mmPercentile: 0.9, prodNet: null, prodChange: null, swapNet: null, weeks: 157, firstDate: "" });
  assert.equal(p.figure, "funds' net above 90% of the last 157 weeks");
  assert.doesNotMatch(p.figure, /range/);
});
