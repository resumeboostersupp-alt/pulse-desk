import test from "node:test";
import assert from "node:assert/strict";
import { block, clearsBar, curve, cutoffs, drift, forwardTally, gapStats, halves, holdingStats, monthsBetween, MODEL_RULE, nextMonth, nextReview, placeboSummary, quantile, rankAll, seeded, shuffled, simulate, stepPortfolio, verdictOf, type Holding, type Ranked } from "./model-portfolio.ts";

const ranking = (n: number, sectorOf: (k: number) => string = (k) => `S${k % 10}`): Ranked[] => Array.from({ length: n }, (_, k) => ({ symbol: `T${String(k + 1).padStart(3, "0")}`, sector: sectorOf(k), score: n - k }));

test("month arithmetic and the next review date", () => {
  assert.equal(monthsBetween("2025-11", "2026-02"), 3);
  assert.equal(nextMonth("2026-12"), "2027-01");
  assert.equal(nextReview("2026-11"), "2026-12-31");
  assert.equal(nextReview("2027-01"), "2027-02-28");
});

test("top fifth and top tenth floor like topTenth", () => {
  assert.deepEqual(cutoffs(1000), { topFifth: 200, topTenth: 100 });
  assert.deepEqual(cutoffs(4), { topFifth: 1, topTenth: 1 });
});

test("rankAll uses the twelve-month return skipping the last month, needs 13 month-ends, ties by symbol", () => {
  const flat = Array.from({ length: 13 }, () => 10);
  const up = [...Array.from({ length: 12 }, (_, k) => 10 + k), 5];
  const gap: Array<number | null> = [...flat];
  gap[3] = null;
  const series = new Map<string, Array<number | null>>([["BBB", flat], ["UP", up], ["AAA", flat], ["GAP", gap]]);
  const r = rankAll(series, 12, (s) => (s === "UP" ? "Tech" : ""));
  assert.deepEqual(r.map((x) => x.symbol), ["UP", "AAA", "BBB"]);
  assert.equal(r[0].score, 21 / 10 - 1);
  assert.equal(r[1].sector, MODEL_RULE.otherSector);
});

test("first fill: 20 slots by rank, equal amounts, sector cap skips, cost on the whole amount", () => {
  // Sectors: the first 8 stocks are all Tech, the rest spread out.
  const rk = ranking(1000, (k) => (k < 8 ? "Tech" : `S${k % 10}`));
  const s = stepPortfolio([], rk, "2020-01");
  assert.equal(s.holdings.length, 20);
  assert.equal(s.holdings.filter((h) => h.sector === "Tech").length, 5);
  assert.deepEqual(s.skipped.map((x) => x.rank), [6, 7, 8]);
  assert.match(s.skipped[0].reason, /6 holdings in Tech/);
  assert.ok(s.holdings.every((h) => Math.abs(h.weight - 1 / 20) < 1e-12 && h.bought === "2020-01"));
  assert.ok(Math.abs(s.turnover - 1) < 1e-12);
  assert.ok(Math.abs(s.cost - 0.001) < 1e-15);
});

test("a holding is kept while in the top fifth and sold once it leaves; the slot goes to the best stock not held", () => {
  const rk = ranking(100);
  const first = stepPortfolio([], rk, "2020-01");
  const held = new Set(first.holdings.map((h) => h.symbol));
  // Next month: the first holding falls to rank 30 (outside the top fifth of 100 = 20), another to rank 15 (inside).
  const moved = [...rk];
  const [gone] = moved.splice(0, 1);
  moved.splice(29, 0, gone);
  const second = stepPortfolio(first.holdings, moved, "2020-02");
  assert.equal(second.sells.length, 1);
  assert.equal(second.sells[0].symbol, gone.symbol);
  assert.equal(second.sells[0].rank, 30);
  assert.equal(second.sells[0].monthsHeld, 1);
  assert.match(second.sells[0].reason, /Left the top fifth: ranked 30 of 100, and the top fifth ends at 20/);
  assert.equal(second.buys.length, 1);
  assert.ok(!held.has(second.buys[0].symbol));
  assert.equal(second.holdings.length, 20);
});

test("no change: no trade, no cost, weights left to drift", () => {
  const rk = ranking(200);
  const first = stepPortfolio([], rk, "2020-01");
  const drifted: Holding[] = first.holdings.map((h, k) => ({ ...h, weight: k === 0 ? 0.1 : 0.9 / 19 }));
  const same = stepPortfolio(drifted, rk, "2020-02");
  assert.equal(same.changed, false);
  assert.equal(same.turnover, 0);
  assert.equal(same.cost, 0);
  assert.equal(same.holdings[0].weight, 0.1);
});

test("a change brings every holding back to equal; turnover counts sells, buys and trims", () => {
  const rk = ranking(100);
  const first = stepPortfolio([], rk, "2020-01");
  const drifted: Holding[] = first.holdings.map((h, k) => ({ ...h, weight: k === 0 ? 0.1 : 0.9 / 19 }));
  const moved = [...rk];
  const [gone] = moved.splice(19, 1);
  moved.push(gone);
  const s = stepPortfolio(drifted, moved, "2020-02");
  assert.equal(s.sells.length, 1);
  assert.ok(s.holdings.every((h) => Math.abs(h.weight - 0.05) < 1e-12));
  // Sold 0.9/19, bought 0.05, trimmed the first from 0.1 to 0.05, topped up 18 others from 0.9/19 to 0.05.
  const expected = 0.9 / 19 + 0.05 + 0.05 + 18 * (0.05 - 0.9 / 19);
  assert.ok(Math.abs(s.turnover - expected) < 1e-12);
  assert.ok(Math.abs(s.cost - 0.001 * expected) < 1e-15);
});

test("an unranked holding is sold with its own reason", () => {
  const rk = ranking(100);
  const first = stepPortfolio([], rk, "2020-01");
  const without = rk.filter((r) => r.symbol !== first.holdings[3].symbol);
  const s = stepPortfolio(first.holdings, without, "2020-03");
  assert.equal(s.sells[0].rank, null);
  assert.equal(s.sells[0].monthsHeld, 2);
  assert.match(s.sells[0].reason, /Could not be ranked/);
});

test("drift: weighted return, missing return counts as zero, weights renormalised", () => {
  const h: Holding[] = [{ symbol: "A", sector: "x", bought: "2020-01", weight: 0.5 }, { symbol: "B", sector: "x", bought: "2020-01", weight: 0.5 }];
  const d = drift(h, (s) => (s === "A" ? 0.2 : null));
  assert.ok(Math.abs(d.gross - 0.1) < 1e-12);
  assert.ok(Math.abs(d.holdings[0].weight - 0.6 / 1.1) < 1e-12);
});

test("simulate charges each step's cost to the month after it and counts holding times", () => {
  const rk = ranking(100);
  const swapped = [...rk];
  const [gone] = swapped.splice(0, 1);
  swapped.push(gone);
  const rankings = [rk, rk, swapped];
  const sim = simulate({ length: 3, monthAt: (k) => `2020-0${k + 1}`, nextAt: (k) => `2020-0${k + 2}`, rankingAt: (k) => rankings[k], returnOf: () => 0.01, yardAt: () => 0.005, cost: 0.001 });
  assert.equal(sim.cases.length, 3);
  assert.ok(Math.abs(sim.cases[0].port - (0.01 - 0.001)) < 1e-12);
  assert.ok(Math.abs(sim.cases[1].port - 0.01) < 1e-12);
  assert.deepEqual(sim.completed, [2]);
  assert.equal(sim.trades, 2);
  assert.equal(sim.open, 20);
});

test("curve, gap statistics, halves and the bar", () => {
  const c = curve([0.1, -0.5, 0.2]);
  assert.ok(Math.abs(c.worstFall - -0.5) < 1e-12);
  assert.ok(Math.abs(c.yearly - (12 * -0.2) / 3) < 1e-12);
  const g = gapStats([0.01, 0.03]);
  assert.ok(Math.abs(g.mean - 0.02) < 1e-12);
  assert.ok(Math.abs(g.se - Math.sqrt(0.0002 / 2)) < 1e-12);
  assert.deepEqual(halves([1, 2, 3, 4, 5]), [[1, 2], [3, 4, 5]]);
  const strong = { months: 30, mean: 0.01, se: 0.004, t: 2.5 };
  assert.equal(clearsBar(strong, strong), true);
  assert.equal(clearsBar(strong, { ...strong, t: 1.9 }), false);
  assert.equal(clearsBar({ ...strong, months: 23 }, strong), false);
  const b = block([{ month: "2020-02", port: 0.02, yard: 0.01, gross: 0.02, cost: 0 }, { month: "2020-03", port: 0, yard: 0.01, gross: 0, cost: 0 }]);
  assert.equal(b.ahead, 0.5);
  assert.equal(b.from, "2020-02");
});

test("holding statistics: median, quarter marks, longest, share under 3 months", () => {
  const h = holdingStats([1, 2, 3, 4, 10], 20);
  assert.equal(h.median, 3);
  assert.equal(h.q25, 2);
  assert.equal(h.q75, 4);
  assert.equal(h.longest, 10);
  assert.equal(h.under3, 0.4);
  assert.equal(quantile([], 0.5), null);
});

test("placebo and verdict", () => {
  const gaps = Array.from({ length: 100 }, (_, k) => k / 10000);
  const p = placeboSummary(0.00985, gaps, 5);
  assert.equal(p.beaten, 0.99);
  assert.equal(p.realAbove95, true);
  assert.equal(p.broken, false);
  const strong = { months: 150, mean: 0.01, se: 0.004, t: 2.5 };
  assert.equal(verdictOf(strong, strong, p).verdict, "PASS");
  assert.equal(verdictOf(strong, { ...strong, t: 1 }, p).verdict, "NO EDGE");
  assert.equal(verdictOf(strong, strong, placeboSummary(0.005, gaps, 5)).verdict, "NO EDGE");
  assert.equal(verdictOf(strong, strong, placeboSummary(0.00985, gaps, 11)).verdict, "VOID");
  assert.equal(verdictOf(strong, strong, p, "the feed refused").verdict, "VOID");
});

test("the seeded stream repeats and the shuffle keeps every item", () => {
  const a = seeded(MODEL_RULE.seed);
  const b = seeded(MODEL_RULE.seed);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
  const items = Array.from({ length: 50 }, (_, k) => k);
  const s = shuffled(items, seeded(1));
  assert.deepEqual([...s].sort((x, y) => x - y), items);
  assert.notDeepEqual(s, items);
});

test("forward tally: too few, collecting, judged", () => {
  const months = (n: number, gap: number) => Array.from({ length: n }, (_, k) => ({ month: `${2027 + Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, "0")}`, port: 0.01 + gap + (k % 2 ? 0.001 : -0.001), yard: 0.01 }));
  assert.equal(forwardTally(months(5, 0.01)).status, "too few");
  assert.equal(forwardTally(months(30, 0.01)).status, "collecting");
  assert.equal(forwardTally(months(36, 0.01)).status, "PASS");
  assert.equal(forwardTally(months(36, 0)).status, "NO EDGE");
  assert.equal(forwardTally([]).portfolio, null);
});
