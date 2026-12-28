// value1: every formula of the Undervalued tab against figures worked out by hand (the comments show the arithmetic).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FundPeriod, Fundamentals } from "../outside/sec-facts.ts";
import type { ValueFacts } from "./facts.ts";
import { VALUE_RULE, altmanZ, figuresOf, fifths, marketValue, median, ownHistory, percentileOf, profitGrowth, rankValue, splitMultiple, ttmOperatingIncome, type ValueInput } from "./score.ts";

const close = (a: number | null, b: number, eps = 1e-9) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} is not ${b}`);

function period(end: string, p: Partial<FundPeriod> = {}): FundPeriod {
  return { end, form: "10-Q", revenue: null, grossProfit: null, operatingIncome: null, netIncome: null, epsDiluted: null, operatingCashFlow: null, capex: null, freeCashFlow: null, cash: null, totalDebt: null, netDebt: null, totalAssets: null, equity: null, sharesOutstanding: null, dilutedShares: null, grossMargin: null, operatingMargin: null, netMargin: null, derived: [], ...p };
}

/** A company with twelve months to 2026-09-30: revenue 110M, net income 10M, operating income 4M a quarter, FCF 12M. */
function fund(o: { ni?: number | null; opinc?: number | null; debt?: number | null; cash?: number | null; equity?: number | null; sharesAsOf?: string; ttmEnd?: string } = {}): Fundamentals {
  const ends = ["2025-12-31", "2026-03-31", "2026-06-30", o.ttmEnd ?? "2026-09-30"];
  const opq = o.opinc === undefined ? 4e6 : o.opinc;
  return {
    entity: "Test Co",
    quarters: ends.map((end) => period(end, { operatingIncome: opq })),
    years: [],
    ttm: { end: o.ttmEnd ?? "2026-09-30", basis: "four quarters", revenue: 110e6, netIncome: o.ni === undefined ? 10e6 : o.ni, eps: null, operatingCashFlow: 20e6, freeCashFlow: 12e6 },
    shares: { value: 10e6, asOf: o.sharesAsOf ?? "2026-10-30", basis: "cover page" },
    latest: { end: "2026-09-30", cash: o.cash === undefined ? 30e6 : o.cash, totalDebt: o.debt === undefined ? 50e6 : o.debt, netDebt: null, equity: o.equity === undefined ? 80e6 : o.equity, totalAssets: 200e6 },
    filed: "2026-11-05",
    tags: {},
  };
}

function facts(p: Partial<ValueFacts> = {}): ValueFacts {
  return {
    v: 1,
    readDay: "2026-12-01",
    years: [],
    // Altman Z inputs (millions): CA 60, CL 30, RE 40, TL 100, TA 200.
    balance: { end: "2026-09-30", currentAssets: 60e6, currentLiabilities: 30e6, totalLiabilities: 100e6, retainedEarnings: 40e6, totalAssets: 200e6 },
    quality: { end: "2026-09-30", fscore: 6, accruals: -0.04, interestCover: 8, shareChange12m: 0.01 },
    dilution3y: { change: 0.05, from: "2023-10-30", to: "2026-10-30" },
    ...p,
  };
}

function input(o: Partial<ValueInput> = {}): ValueInput {
  return { s: "TST", n: "Test Co", sector: "Industrials", close: 20, day: "2026-12-11", fund: fund(), secReadAt: "2026-12-01T10:00:00Z", facts: facts(), splits: [], months: null, monthsReadDay: null, dividend: null, forecast: null, signal: null, ...o };
}

test("splitMultiple: only splits after the count's date and on or before the price day; one split stored twice counts once", () => {
  const splits = [{ day: "2024-06-10", ratio: 4 }, { day: "2024-06-11", ratio: 4 }, { day: "2025-03-01", ratio: 2 }];
  assert.equal(splitMultiple(splits, "2024-01-01", "2024-12-31"), 4); // the 2024-06-11 row is the same split as 06-10
  assert.equal(splitMultiple(splits, "2024-01-01", "2025-12-31"), 8); // 4 x 2
  assert.equal(splitMultiple(splits, "2024-06-10", "2025-12-31"), 2); // the June split is on the count's own day
  assert.equal(splitMultiple([{ day: "2025-01-02", ratio: 0.1 }], "2024-12-31", "2025-06-01"), 0.1); // 1-for-10 reverse split
  assert.equal(splitMultiple([], "2024-01-01", "2025-01-01"), 1);
});

test("marketValue: a share count filed before a 2-for-1 split is doubled to the close's basis", () => {
  // 50 x 1,000,000 shares x 2 = 100,000,000
  assert.equal(marketValue(50, 1e6, "2024-05-01", [{ day: "2024-06-10", ratio: 2 }], "2024-07-01"), 1e8);
  // The same count filed after the split: no change. 50 x 1,000,000 = 50,000,000
  assert.equal(marketValue(50, 1e6, "2024-06-20", [{ day: "2024-06-10", ratio: 2 }], "2024-07-01"), 5e7);
  assert.equal(marketValue(null, 1e6, "2024-05-01", [], "2024-07-01"), null);
  assert.equal(marketValue(50, null, null, [], "2024-07-01"), null);
});

test("ttmOperatingIncome: four quarters added up, else the fiscal year, else nothing", () => {
  assert.equal(ttmOperatingIncome(fund()), 16e6); // 4 x 4M
  assert.equal(ttmOperatingIncome(fund({ opinc: null })), null);
  const yearly: Fundamentals = { ...fund(), ttm: { ...fund().ttm, basis: "fiscal year", end: "2026-06-30" }, years: [period("2026-06-30", { operatingIncome: 15e6 })] };
  assert.equal(ttmOperatingIncome(yearly), 15e6);
});

test("figuresOf: every ratio and yield of a plain company, by hand", () => {
  const r = figuresOf(input());
  assert.ok("row" in r);
  const row = r.row;
  // market value 20 x 10M = 200M; EV = 200 + 50 - 30 = 220M
  assert.equal(row.marketValue, 200e6);
  assert.equal(row.ev, 220e6);
  close(row.ratios.pe.value, 20); // 200 / 10
  close(row.ratios.evEbit.value, 13.75); // 220 / 16
  close(row.ratios.evSales.value, 2); // 220 / 110
  close(row.ratios.pb.value, 2.5); // 200 / 80
  close(row.ratios.fcfYield.value, 0.06); // 12 / 200
  close(row.yields.earnings.value, 0.05); // 10 / 200
  close(row.yields.ebit.value, 16 / 220);
  close(row.yields.sales.value, 0.5); // 110 / 220
  close(row.yields.book.value, 0.4); // 80 / 200
  close(row.yields.fcf.value, 0.06);
  assert.equal(row.ratios.forwardPe.why, "no analysts' forecast stored");
  assert.equal(row.ratios.dividendYield.why, "dividends not read for this listing yet");
  assert.equal(row.asOf.ttmEnd, "2026-09-30");
  assert.equal(row.asOf.filed, "2026-11-05");
  assert.equal(row.asOf.debtNotFiled, false);
});

test("figuresOf: a loss reads 'loss', never a negative P/E; its earnings yield stays negative for the ranking", () => {
  const r = figuresOf(input({ fund: fund({ ni: -5e6, opinc: -1e6 }) }));
  assert.ok("row" in r);
  assert.equal(r.row.ratios.pe.value, null);
  assert.equal(r.row.ratios.pe.why, "loss");
  close(r.row.yields.earnings.value, -0.025); // -5 / 200
  assert.equal(r.row.ratios.evEbit.why, "operating loss");
  assert.equal(r.row.ratios.peg.why, "loss");
});

test("figuresOf: banks and insurers get no EV/EBIT, EV/sales or Altman Z", () => {
  const r = figuresOf(input({ sector: "Finance" }));
  assert.ok("row" in r);
  assert.equal(r.row.ratios.evEbit.why, "not used for banks and insurers");
  assert.equal(r.row.ratios.evSales.why, "not used for banks and insurers");
  assert.equal(r.row.yields.ebit.value, null);
  assert.equal(r.row.yields.sales.value, null);
  assert.equal(r.row.quality.altmanZ.why, "not used for banks and insurers");
  // F-score 6 and Finance: passes without a Z.
  assert.equal(r.row.quality.tier, "passes");
});

test("figuresOf: forward P/E from a stored forecast; none after a split since it was read; a forecast loss is said", () => {
  const f = { eps: 2.5, period: "Dec 2026", day: "2026-12-05" };
  const a = figuresOf(input({ forecast: f }));
  assert.ok("row" in a);
  close(a.row.ratios.forwardPe.value, 8); // 20 / 2.5
  const b = figuresOf(input({ forecast: f, splits: [{ day: "2026-12-08", ratio: 2 }] }));
  assert.ok("row" in b);
  assert.equal(b.row.ratios.forwardPe.why, "a split since the forecast was read");
  // and the split doubles the count filed on 2026-10-30: 20 x 10M x 2 = 400M
  assert.equal(b.row.marketValue, 400e6);
  const c = figuresOf(input({ forecast: { ...f, eps: -0.4 } }));
  assert.ok("row" in c);
  assert.equal(c.row.ratios.forwardPe.why, "forecast loss");
});

test("figuresOf: no debt filed is read as none (and said); no cash means no enterprise value", () => {
  const a = figuresOf(input({ fund: fund({ debt: null }) }));
  assert.ok("row" in a);
  assert.equal(a.row.ev, 170e6); // 200 + 0 - 30
  assert.equal(a.row.asOf.debtNotFiled, true);
  const b = figuresOf(input({ fund: fund({ cash: null }) }));
  assert.ok("row" in b);
  assert.equal(b.row.ev, null);
  assert.equal(b.row.yields.ebit.why, "no cash figure filed, so no enterprise value");
});

test("figuresOf: negative book reads 'negative book value'; dividend yield 0 for a listing read as not paying", () => {
  const r = figuresOf(input({ fund: fund({ equity: -10e6 }), dividend: { yield: null, day: "2026-12-10", payer: false } }));
  assert.ok("row" in r);
  assert.equal(r.row.ratios.pb.why, "negative book value");
  close(r.row.yields.book.value, -0.05);
  assert.equal(r.row.ratios.dividendYield.value, 0);
});

test("figuresOf: why a stock is not ranked", () => {
  assert.deepEqual(figuresOf(input({ close: null })), { s: "TST", why: "no stored close for the session" });
  assert.deepEqual(figuresOf(input({ fund: null })), { s: "TST", why: "no SEC figures kept for this company" });
  const old = figuresOf(input({ fund: fund({ ttmEnd: "2026-03-31" }) }));
  assert.ok("why" in old && /over 200 days old/.test(old.why)); // 2026-03-31 to 2026-12-11 is 255 days
});

test("altmanZ: 1.2 x 0.15 + 1.4 x 0.2 + 3.3 x 0.08 + 0.6 x 2 + 1.0 x 0.55 = 2.474", () => {
  // WC/TA = 30/200, RE/TA = 40/200, EBIT/TA = 16/200, MV/TL = 200/100, S/TA = 110/200
  close(altmanZ(facts().balance, 16e6, 110e6, 200e6).value, 2.474, 1e-9);
  assert.equal(altmanZ({ ...facts().balance!, currentAssets: null }, 16e6, 110e6, 200e6).why, "no current assets or liabilities filed (an unclassified balance sheet)");
  assert.equal(altmanZ(null, 16e6, 110e6, 200e6).why, "balance-sheet figures not kept yet");
});

test("quality: F 3 or less, or Z under 1.81, is value trap risk; F 4 is unclear; a copy without the extra figures is unclear", () => {
  const trapF = figuresOf(input({ facts: facts({ quality: { end: null, fscore: 3, accruals: null, interestCover: null, shareChange12m: null } }) }));
  assert.ok("row" in trapF && trapF.row.quality.tier === "trap");
  // Z with retained earnings -200M: 0.18 + 1.4 x -1 + 0.264 + 1.2 + 0.55 = 0.794
  const trapZ = figuresOf(input({ facts: facts({ balance: { ...facts().balance!, retainedEarnings: -200e6 } }) }));
  assert.ok("row" in trapZ);
  close(trapZ.row.quality.altmanZ.value, 0.794, 1e-9);
  assert.equal(trapZ.row.quality.tier, "trap");
  const four = figuresOf(input({ facts: facts({ quality: { end: null, fscore: 4, accruals: null, interestCover: null, shareChange12m: null } }) }));
  assert.ok("row" in four && four.row.quality.tier === "unclear");
  const pass = figuresOf(input());
  assert.ok("row" in pass && pass.row.quality.tier === "passes");
  const unread = figuresOf(input({ facts: null }));
  assert.ok("row" in unread);
  assert.equal(unread.row.quality.tier, "unclear");
  assert.equal(unread.row.quality.fscore.why, "kept from the company's next SEC read");
});

test("percentileOf and median", () => {
  assert.equal(percentileOf(5, [1, 5, 9, 3]), 62.5); // (2 below + half of 1 tie) / 4
  assert.equal(percentileOf(0, [1, 2]), 0);
  assert.equal(percentileOf(3, [1, 2]), 100);
  assert.equal(percentileOf(3, []), null);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
});

test("profitGrowth and PEG: 100 -> 172.8 over three years is 20% a year; P/E 20 / 20 = PEG 1.0", () => {
  const y = (end: string, ni: number | null) => ({ end, revenue: null, netIncome: ni, operatingIncome: null, operatingCashFlow: null, capex: null, equity: null, cash: null, totalDebt: null, shares: null, sharesAt: null });
  const years = [y("2022-12-31", 100), y("2023-12-31", 120), y("2024-12-31", 144), y("2025-12-31", 172.8)];
  close(profitGrowth(years).value, 0.2, 1e-12);
  const r = figuresOf(input({ facts: facts({ years }) }));
  assert.ok("row" in r);
  close(r.row.ratios.peg.value, 1, 1e-9);
  assert.equal(profitGrowth([y("2022-12-31", -5), ...years.slice(1)]).why, "a loss at one end of the three years");
  assert.equal(profitGrowth(years.slice(1)).why, "fewer than four fiscal years of profit on file");
});

test("ownHistory: each year end valued at its month-end close, with the count brought across a split to the bars' basis", () => {
  const y = (end: string, ni: number, shares: number, sharesAt: string) => ({ end, revenue: 100, netIncome: ni, operatingIncome: 10, operatingCashFlow: 12, capex: 2, equity: 50, cash: 5, totalDebt: 15, shares, sharesAt });
  // 2023: 10 shares counted before a 2-for-1 split on 2024-06-10 (bars read 2026-12-01 are on the post-split basis).
  const years = [y("2023-12-31", 10, 10, "2024-02-01"), y("2024-12-31", 12, 20, "2025-02-01"), y("2025-12-31", 8, 20, "2026-02-01")];
  const months = [{ m: "2023-12", close: 5 }, { m: "2024-12", close: 6 }, { m: "2025-12", close: 4 }];
  const x = input({ facts: facts({ years }), months, monthsReadDay: "2026-12-01", splits: [{ day: "2024-06-10", ratio: 2 }] });
  const own = ownHistory(x, false);
  assert.equal(own.why, null);
  assert.equal(own.points.length, 3);
  // 2023: mv = 5 x 10 x 2 = 100; EV = 100 + 15 - 5 = 110; earnings 10/100, EBIT 10/110, sales 100/110, book 50/100, FCF 10/100
  close(own.points[0].yields.earnings!, 0.1);
  close(own.points[0].yields.ebit!, 10 / 110);
  close(own.points[0].yields.sales!, 100 / 110);
  close(own.points[0].yields.book!, 0.5);
  close(own.points[0].yields.fcf!, 0.1);
  // 2024: mv = 6 x 20 = 120 (counted after the split): earnings 12/120 = 0.1
  close(own.points[1].yields.earnings!, 0.1);
  // 2025: mv = 4 x 20 = 80: earnings 8/80 = 0.1
  close(own.points[2].yields.earnings!, 0.1);
  assert.equal(ownHistory(input({ facts: facts({ years }) }), false).why, "no month-end price history stored for this listing yet");
  assert.match(ownHistory(input({ facts: facts({ years: years.slice(0, 2) }), months, monthsReadDay: "2026-12-01" }), false).why ?? "", /only 2 past year ends/);
});

test("rankValue: sector percentiles, valuation, tilt and the order (passes, unclear, trap; then score)", () => {
  // Eleven Industrials whose only difference is net income, so earnings yields 1%..11%; all else equal.
  const xs: ValueInput[] = [];
  for (let i = 1; i <= 11; i++) xs.push(input({ s: `S${String(i).padStart(2, "0")}`, fund: fund({ ni: i * 2e6 }) }));
  // S11 (cheapest on earnings) reads Sell; S10 reads Buy; S09 is a trap.
  xs[10] = { ...xs[10], signal: "sell" };
  xs[9] = { ...xs[9], signal: "buy" };
  xs[8] = { ...xs[8], facts: facts({ quality: { end: null, fscore: 2, accruals: null, interestCover: null, shareChange12m: null } }) };
  const { rows, notRanked } = rankValue(xs);
  assert.equal(notRanked.length, 0);
  const by = new Map(rows.map((r) => [r.s, r]));
  // S11's earnings yield beats all 10 others: 100. Its other four yields tie with all 10 others: 50 each.
  assert.equal(by.get("S11")!.sectorPct.earnings, 100);
  assert.equal(by.get("S11")!.sectorPct.book, 50);
  assert.equal(by.get("S11")!.peers.earnings, "sector");
  // valuation = (100 + 50 x 4) / 5 = 60; Sell tilt -5 -> 55
  assert.equal(by.get("S11")!.valuation, 60);
  assert.equal(by.get("S11")!.score, 55);
  // S10: earnings beats 9 of 10 -> 90; (90 + 200) / 5 = 58; Buy +5 -> 63
  assert.equal(by.get("S10")!.score, 63);
  // order: S10 (63) first, S11 (55) next ... S09 (a trap) last whatever its score.
  assert.equal(rows[0].s, "S10");
  assert.equal(rows[1].s, "S11");
  assert.equal(rows[rows.length - 1].s, "S09");
  // fifths: ceil(11/5) = 3 names each
  const f = fifths(rows);
  assert.deepEqual(f.top, ["S10", "S11", "S08"]);
  assert.deepEqual(f.cheapestByValuation, ["S11", "S10", "S09"]);
});

test("rankValue: fewer than 10 sector peers uses every ranked stock; fewer than 3 yields is not ranked", () => {
  const xs = [input({ s: "A", sector: "Energy" }), input({ s: "B", sector: "Utilities", fund: fund({ ni: 20e6 }) })];
  const { rows } = rankValue(xs);
  assert.equal(rows.find((r) => r.s === "A")!.peers.earnings, "all");
  const thin = input({ s: "C", sector: "Finance", fund: { ...fund({ ni: null, equity: null }) } });
  // Finance: no EV yields; no net income; no equity -> only FCF: 1 of 5
  const out = rankValue([thin]);
  assert.equal(out.rows.length, 0);
  assert.match(out.notRanked[0].why, /only 1 of the five yields/);
  assert.equal(VALUE_RULE.minYields, 3);
});

test("sig19: revenue set aside takes a company off the list with its reason; a Finance company stays, as none of its yields use revenue", () => {
  const f = fund();
  const aside: Fundamentals = { ...f, ttm: { ...f.ttm, revenue: null }, held: { why: "cash", quarters: [], years: [], ttm: 4e6, valueYears: [], fscore: 6, other: null } };
  const out = figuresOf(input({ fund: aside, sector: "Real Estate" }));
  assert.match("why" in out ? out.why : "", /^revenue not known: the revenue read from its filings is below the cash it took in every quarter/);
  const bank = figuresOf(input({ fund: aside, sector: "Finance" }));
  assert.ok("row" in bank);
  const whole = figuresOf(input({ sector: "Finance" }));
  assert.ok("row" in whole);
  assert.deepEqual(bank.row.yields, whole.row.yields);
  assert.equal(bank.row.ratios.evSales.value, null);
});
