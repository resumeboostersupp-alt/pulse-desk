// The Dividends tab's arithmetic, worked by hand: the chart parser, the payer's rhythm and one-off payments, yearly
// rates and streaks, total return with dividends reinvested, the SEC side, the flags, the table row, the reader's
// order and the filters. No network, no database.
//
//   node --experimental-strip-types --test src/lib/dividends.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BDC_SYMBOLS, CAP_BANDS, FORM_TEXT, capBand, formOf,
  NO_FILTERS, PER_YEAR, buildRow, chartUrl, firstWholeYear, growth, monthAdd, parseChart, passes, payoutNotComparable, readOrder, returnsOver, rhythm, secSide,
  streakText, summarise, trapText, traps, viewCounts, yearRates, yahooSymbol,
  type DivEvent, type ListingInfo, type MonthBar, type SecInput,
} from "./dividends.ts";
import { parseFundamentals } from "./outside/sec-facts.ts";

const TODAY = "2026-12-12";
const near = (a: number | null | undefined, b: number, eps = 1e-9) => assert.ok(a != null && Math.abs(a - b) <= eps, `${a} is not ${b}`);
/** Month bars from `from` to `to` inclusive at a close given per month index. */
function bars(from: string, to: string, close: (i: number, m: string) => number): MonthBar[] {
  const out: MonthBar[] = [];
  for (let m = from, i = 0; m <= to; m = monthAdd(m, 1), i++) out.push({ m, close: close(i, m) });
  return out;
}
/** A quarterly payer: ex-days on the 10th of Feb, May, Aug and Nov, the amount by year. */
function quarterly(fromYear: number, toYear: number, amount: (y: number) => number, lastMonth = 11): DivEvent[] {
  const out: DivEvent[] = [];
  for (let y = fromYear; y <= toYear; y++) for (const mo of [2, 5, 8, 11]) if (y < toYear || mo <= lastMonth) out.push({ day: `${y}-${String(mo).padStart(2, "0")}-10`, amount: amount(y) });
  return out;
}
const STOCK: ListingInfo = { name: "Steady Corp", sector: "Industrials", kind: "Stock" };

test("month arithmetic and Yahoo's symbol spelling", () => {
  assert.equal(monthAdd("2026-01", -1), "2025-12");
  assert.equal(monthAdd("2026-11", 14), "2028-01");
  assert.equal(monthAdd("2026-12", -120), "2016-12");
  assert.equal(yahooSymbol("brk.b"), "BRK-B");
  assert.equal(firstWholeYear("2014-10"), 2015);
  assert.equal(firstWholeYear("2015-01"), 2015);
  const url = chartUrl("BRK.B", Date.parse("2026-12-12T00:00:00Z"));
  assert.match(url, /^https:\/\/query1\.finance\.yahoo\.com\/v8\/finance\/chart\/BRK-B\?period1=\d+&period2=\d+&interval=1mo&events=div%2Csplit$/);
  const [, p1, p2] = /period1=(\d+)&period2=(\d+)/.exec(url)!;
  near((Number(p2) - Number(p1)) / (365.25 * 86_400), 146 / 12, 0.01);
});

test("the chart parser: one bar a month (the later one kept), payments by ex-day, a bad row dropped, never throws", () => {
  const t = (iso: string) => Date.parse(iso) / 1000;
  const raw = {
    chart: {
      result: [{
        meta: { currency: "USD", instrumentType: "EQUITY" },
        timestamp: [t("2026-10-01T04:00:00Z"), t("2026-11-02T05:00:00Z"), t("2026-12-01T05:00:00Z"), t("2026-12-11T21:00:00Z"), t("2026-09-01T04:00:00Z")],
        indicators: { quote: [{ close: [100, 102, 104, 105, null] }] },
        events: {
          dividends: { a: { amount: 0.5, date: t("2026-11-10T14:30:00Z") }, b: { amount: 0.5, date: t("2026-08-10T13:30:00Z") }, c: { amount: 2, date: t("2026-11-10T14:30:00Z") }, bad: { amount: -1, date: t("2026-05-10T13:30:00Z") } },
          splits: { s: { date: t("2025-06-02T13:30:00Z"), numerator: 3, denominator: 1 } },
        },
      }],
    },
  };
  const c = parseChart(raw)!;
  assert.deepEqual(c.months, [{ m: "2026-10", close: 100 }, { m: "2026-11", close: 102 }, { m: "2026-12", close: 105 }]);
  assert.deepEqual(c.events, [{ day: "2026-08-10", amount: 0.5 }, { day: "2026-11-10", amount: 2.5 }]);
  assert.deepEqual(c.splits, [{ day: "2025-06-02", ratio: 3 }]);
  assert.deepEqual([c.currency, c.type], ["USD", "EQUITY"]);
  assert.equal(parseChart({ chart: { result: [] } }), null);
  assert.equal(parseChart(null), null);
  assert.deepEqual(parseChart({ chart: { result: [{}] } }), { months: [], events: [], splits: [], currency: null, type: null });
});

test("rhythm: a quarterly payer; a one-off between two regular payments is marked and does not change the rhythm", () => {
  const ev = [...quarterly(2023, 2026, () => 0.5), { day: "2025-12-15", amount: 3 }];
  const r = rhythm(ev);
  assert.deepEqual([r.freq, r.perYear, r.variable], ["quarterly", 4, false]);
  assert.deepEqual(r.payments.filter((p) => p.special).map((p) => p.day), ["2025-12-15"]);
  // A real raise (the next payments stay high, on the rhythm) is not a one-off.
  const raised = rhythm(quarterly(2023, 2026, (y) => (y >= 2025 ? 1.2 : 0.5)));
  assert.equal(raised.payments.some((p) => p.special), false);
  assert.equal(raised.freq, "quarterly");
  // Monthly, yearly, and too few payments to tell.
  assert.equal(rhythm(Array.from({ length: 14 }, (_, i) => ({ day: `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}-15`, amount: 0.1 }))).freq, "monthly");
  assert.equal(rhythm([{ day: "2023-06-01", amount: 1 }, { day: "2024-06-03", amount: 1 }, { day: "2025-06-02", amount: 1 }]).freq, "yearly");
  assert.deepEqual([rhythm([{ day: "2025-06-02", amount: 1 }]).freq, rhythm([]).freq], ["irregular", "irregular"]);
  assert.equal(PER_YEAR.irregular, null);
  // A fund whose payments swing has no fixed rate.
  assert.equal(rhythm(quarterly(2024, 2026, (y) => y).map((e, i) => ({ ...e, amount: [0.3, 0.6, 0.2, 0.7][i % 4] }))).variable, true);
});

test("a year's rate: complete calendar years only; an ex-day that slipped over New Year is not a raise or a cut", () => {
  // Quarterly at 0.25 from 2020, but the November 2023 ex-day fell on 2024-01-03: 2023 has three payments, 2024 has five.
  const ev = quarterly(2020, 2026, () => 0.25).map((e) => (e.day === "2023-11-10" ? { ...e, day: "2024-01-03" } : e));
  const years = yearRates(rhythm(ev), "2019-06", TODAY);
  assert.deepEqual(years.map((y) => y.year), [2020, 2021, 2022, 2023, 2024, 2025], "the current year is not complete");
  for (const y of years) near(y.rate, 1);
  assert.deepEqual(years.filter((y) => y.normalised).map((y) => [y.year, y.n]), [[2023, 3], [2024, 5]]);
  // The year the window cuts is left out; a mid-year start is not a year's rate.
  const started = yearRates(rhythm(quarterly(2022, 2026, () => 0.25).filter((e) => e.day >= "2022-11-01")), "2014-10", TODAY);
  assert.deepEqual(started.map((y) => y.year), [2023, 2024, 2025]);
  assert.deepEqual(yearRates(rhythm(quarterly(2020, 2026, () => 0.25)), "2021-03", TODAY).map((y) => y.year), [2022, 2023, 2024, 2025]);
});

test("growth: compounded rates, the run of raises, years without a cut, and 'N+' only when the run fills the store", () => {
  // 1.00 a year in 2015, +10% a year to 2025: 1.1^10.
  const ev = quarterly(2015, 2026, (y) => 0.25 * 1.1 ** (Math.min(y, 2025) - 2015));
  const years = yearRates(rhythm(ev), "2014-10", TODAY);
  const g = growth(years, TODAY, 2015);
  near(g.g1, 0.1, 1e-9);
  near(g.g5, 0.1, 1e-9);
  near(g.g10, 0.1, 1e-9);
  assert.deepEqual([g.streak, g.streakCapped, g.noCut, g.noCutCapped, g.lastCutYear], [10, true, 10, true, null]);
  // Flat for three years, then a cut in 2022, then raises: the raise run is 3, the no-cut run 3, neither capped.
  const rate: Record<number, number> = { 2018: 1, 2019: 1, 2020: 1, 2021: 1, 2022: 0.5, 2023: 0.6, 2024: 0.7, 2025: 0.8 };
  const g2 = growth(yearRates(rhythm(quarterly(2018, 2025, (y) => rate[y] / 4)), "2014-10", TODAY), TODAY, 2015);
  assert.deepEqual([g2.streak, g2.streakCapped, g2.noCut, g2.noCutCapped, g2.lastCutYear], [3, false, 3, false, 2022]);
  near(g2.g3, (0.8 / 0.5) ** (1 / 3) - 1);
  assert.equal(g2.g10, null, "no figure without a year ten back");
  // A dividend that started in 2022: the run is its real length, not "N+".
  const g3 = growth(yearRates(rhythm(quarterly(2022, 2025, (y) => 0.1 * (y - 2020))), "2014-10", TODAY), TODAY, 2015);
  assert.deepEqual([g3.streak, g3.streakCapped], [3, false]);
  // Nothing paid last year: no current streak, no growth rate.
  const stopped = growth(yearRates(rhythm(quarterly(2018, 2023, () => 0.25)), "2014-10", TODAY), TODAY, 2015);
  assert.deepEqual([stopped.streak, stopped.noCut, stopped.g1, stopped.lastYear], [0, 0, null, 2023]);
});

test("total return: dividends reinvested at the month's close, through the last complete month, beside price alone", () => {
  // Flat at 100 for a year with 1.00 paid in each of four months: (101/100)^4 - 1 with dividends, 0 on price.
  const months = bars("2024-10", "2026-12", () => 100);
  const ev = quarterly(2025, 2026, () => 1);
  const r1 = returnsOver(months, ev, 1, TODAY, 4)!;
  assert.deepEqual([r1.from, r1.to, r1.years], ["2025-11", "2026-11", 1]);
  near(r1.total, 1.01 ** 4 - 1);
  near(r1.price, 0);
  near(r1.fromDividends, 1.01 ** 4 - 1);
  near(r1.yieldOnCost, 0.04);
  // Price doubles over two years with no dividend: sqrt(2) - 1 a year either way.
  const up = bars("2024-11", "2026-12", (i) => 50 * 2 ** (i / 24));
  const r2 = returnsOver(up, [], 2, TODAY, 0)!;
  near(r2.total, Math.SQRT2 - 1, 1e-9);
  near(r2.price, Math.SQRT2 - 1, 1e-9);
  assert.equal(r2.yieldOnCost, null);
  // One step by hand: 100 -> 90 with 5 paid in the month, then 90 -> 99: (95/100) * (99/90) = 1.045.
  const two = [{ m: "2025-11", close: 100 }, ...bars("2025-12", "2026-10", () => 100), { m: "2026-11", close: 100 }, { m: "2026-12", close: 1 }];
  two[11] = { m: "2026-10", close: 90 };
  two[12] = { m: "2026-11", close: 99 };
  near(returnsOver(two, [{ day: "2026-10-20", amount: 5 }], 1, TODAY, 5)!.total, 0.95 * 1.1 - 1);
  near(returnsOver(two, [{ day: "2026-10-20", amount: 5 }], 1, TODAY, 5)!.price, -0.01);
  // Not enough history, a missing month, or a jump past six times in a month: no figure.
  assert.equal(returnsOver(months, ev, 3, TODAY, 4), null);
  assert.equal(returnsOver(months.filter((b) => b.m !== "2026-03"), ev, 1, TODAY, 4), null);
  assert.equal(returnsOver(months.map((b) => (b.m >= "2026-06" ? { ...b, close: 1000 } : b)), ev, 1, TODAY, 4), null);
});

test("one listing's summary: trailing and forward figures, the last raise, a cut, an overdue payment, the next ex-day estimate", () => {
  const months = bars("2014-10", "2026-12", (i) => 40 + i * 0.1);
  const s = summarise({ months, events: quarterly(2015, 2026, (y) => (y >= 2026 ? 0.3 : 0.25)), today: TODAY });
  assert.equal(s.payer, true);
  near(s.ttm, 1.2);
  assert.equal(s.n12, 4);
  near(s.fwd, 1.2);
  assert.deepEqual(s.raise && [s.raise.day, Math.round(s.raise.pct * 1000) / 1000], ["2026-02-10", 0.2]);
  assert.deepEqual([s.cutPct, s.late, s.freq, s.through], [null, false, "quarterly", "2026-11"]);
  assert.equal(s.nextEst, "2027-02-10", "the last ex-day plus the usual gap (92 days)");
  assert.ok(s.r10 && s.r5 && s.r1);
  near(s.px12, (40 + 145 * 0.1) / (40 + 133 * 0.1) - 1);
  assert.equal(s.sec, null);
  // A cut: the latest regular payment is below the one before; the forward rate is the new, lower rate.
  const cut = summarise({ months, events: quarterly(2015, 2026, () => 0.25).map((e) => (e.day === "2026-11-10" ? { ...e, amount: 0.1 } : e)), today: TODAY });
  near(cut.cutPct, -0.6);
  near(cut.fwd, 0.4);
  near(cut.ttm, 0.85);
  // Stopped paying in February: overdue, no forward rate, no estimated date; still a payer (a payment within two years).
  const late = summarise({ months, events: quarterly(2015, 2026, () => 0.25, 2), today: TODAY });
  assert.deepEqual([late.late, late.fwd, late.nextEst, late.payer], [true, null, null, true]);
  // Never paid, and paid long ago: not payers.
  assert.equal(summarise({ months, events: [], today: TODAY }).payer, false);
  assert.equal(summarise({ months, events: quarterly(2015, 2020, () => 0.25), today: TODAY }).payer, false);
  // A one-off is in the trailing total, marked, and left out of the forward rate.
  const sp = summarise({ months, events: [...quarterly(2015, 2026, () => 0.25), { day: "2026-06-20", amount: 2 }], today: TODAY });
  near(sp.ttm, 3);
  near(sp.ttmSpecial, 2);
  near(sp.fwd, 1);
});

const sec = (over: Partial<{ dps: number | null; paid: number | null; buybacks: number | null; netIncome: number | null; fcf: number | null }> = {}): SecInput => {
  const v = { dps: 1, paid: 100e6, buybacks: 50e6, netIncome: 250e6, fcf: 200e6, ...over };
  return {
    payouts: { years: [], ttm: { end: "2026-09-30", basis: "four quarters", dividendsPerShare: v.dps, dividendsPaid: v.paid, buybacks: v.buybacks } },
    ttm: { end: "2026-09-30", netIncome: v.netIncome, eps: 2.5, freeCashFlow: v.fcf },
    years: [{ end: "2024-12-31", netIncome: 1, epsDiluted: 1, freeCashFlow: 1, operatingIncome: 300e6, dilutedShares: 104e6 }, { end: "2025-12-31", netIncome: 1, epsDiluted: 1, freeCashFlow: 1, operatingIncome: 320e6, dilutedShares: 100e6 }],
    latest: { end: "2026-09-30", netDebt: 640e6 },
  };
};

test("the SEC side: payout ratios on the same twelve months, a loss is not a ratio, and the two sources compared", () => {
  const ev = quarterly(2015, 2026, () => 0.25);
  const s = secSide(sec(), ev, [])!;
  near(s.payoutEarnings, 0.4);
  near(s.payoutFcf, 0.5);
  assert.deepEqual([s.lossEarnings, s.lossFcf, s.check, s.end, s.basis], [false, false, "agrees", "2026-09-30", "four quarters"]);
  near(s.sharesChange, 100 / 104 - 1);
  assert.equal(s.netDebtToOperatingIncome, null, "operating income is taken from the fiscal year ending the same day only");
  assert.match(s.checkNote!, /\$1\.00 a share declared in the twelve months to 2026-09-30; stored payments .* add to \$1\.00/);
  const loss = secSide(sec({ netIncome: -5e6, fcf: 0 }), ev, [])!;
  assert.deepEqual([loss.payoutEarnings, loss.payoutFcf, loss.lossEarnings, loss.lossFcf], [null, null, true, true]);
  assert.equal(secSide(sec({ dps: 2 }), ev, [])!.check, "differs");
  const split = secSide(sec({ dps: 2 }), ev, [{ day: "2026-06-01" }])!;
  assert.deepEqual([split.check, split.checkNote], [null, "not compared: a split since changes the per-share basis of the filed figure"]);
  // No payouts block (a copy parsed before this round), or a company that reports none: no SEC side.
  assert.equal(secSide({ ttm: { end: "2026-09-30", netIncome: 1, eps: 1, freeCashFlow: 1 } }, ev, []), null);
  assert.equal(secSide(sec({ dps: null, paid: null, buybacks: null }), ev, []), null);
  assert.equal(secSide(null, ev, []), null);
});

test("the SEC parser reads dividends per share, dividends paid and buybacks per fiscal year and for twelve months", () => {
  const usd = (pairs: Array<[string, string, number, string]>) => ({ units: { USD: pairs.map(([start, end, val, form]) => ({ start, end, val, form, filed: `${end.slice(0, 4)}-12-31` })) } });
  const facts = {
    entityName: "Made Up Payer",
    facts: {
      "us-gaap": {
        Revenues: usd([["2024-01-01", "2024-12-31", 900, "10-K"], ["2025-01-01", "2025-12-31", 1000, "10-K"]]),
        PaymentsOfDividendsCommonStock: usd([["2024-01-01", "2024-12-31", 80, "10-K"], ["2025-01-01", "2025-12-31", 100, "10-K"]]),
        PaymentsForRepurchaseOfCommonStock: usd([["2025-01-01", "2025-12-31", -40, "10-K"]]),
        CommonStockDividendsPerShareDeclared: { units: { "USD/shares": [{ start: "2025-01-01", end: "2025-12-31", val: 1.2, form: "10-K", filed: "2026-02-01" }] } },
      },
    },
  };
  const f = parseFundamentals(facts);
  assert.deepEqual(f.payouts!.years, [{ end: "2024-12-31", dividendsPerShare: null, dividendsPaid: 80, buybacks: null }, { end: "2025-12-31", dividendsPerShare: 1.2, dividendsPaid: 100, buybacks: 40 }]);
  assert.deepEqual(f.payouts!.ttm, { end: "2025-12-31", dividendsPerShare: 1.2, dividendsPaid: 100, buybacks: 40, basis: "fiscal year" });
  assert.equal(f.tags.dividendsPaid, "PaymentsOfDividendsCommonStock");
  assert.deepEqual(parseFundamentals({}).payouts, { years: [], ttm: null });
});

test("the row and its flags: yields on the stored close, flags never hide a row, structures without a comparable payout", () => {
  const months = bars("2014-10", "2026-12", (i) => (i >= 134 ? 10 : 20));
  // The price halved a year ago... no: it fell from 20 to 10 at month 134 (2025-12), so twelve complete months show -50%.
  const s = summarise({ months, events: quarterly(2015, 2026, () => 0.25), today: TODAY, sec: sec({ netIncome: 50e6, fcf: 60e6 }) });
  near(s.px12, -0.5);
  const row = buildRow("STDY", s, STOCK, { close: 10, day: "2026-12-11" });
  near(row.yT, 0.1);
  near(row.yF, 0.1);
  near(row.poE, 2);
  near(row.inc10, 10_000 * (1 / 20));
  assert.deepEqual(row.traps, ["price-fell", "payout"]);
  assert.match(trapText("price-fell", row, s), /price fell 50% over the last twelve complete months/);
  assert.match(trapText("payout", row), /more than both the profit and the free cash flow/);
  // The same figures on a property trust: the ratio is "not comparable" and is not a flag.
  const reit = buildRow("RLTY", s, { name: "Some Realty Trust", sector: "Real Estate", kind: "Stock" }, { close: 10, day: "2026-12-11" });
  assert.deepEqual([reit.poE, reit.poNote, reit.traps], [null, "n/c", ["price-fell"]]);
  assert.match(payoutNotComparable({ name: "Pipeline Partners LP", sector: "Energy", kind: "Stock" })!, /partnerships/);
  assert.match(payoutNotComparable({ name: "A Fund", sector: "", kind: "Fund" })!, /fund/);
  assert.equal(payoutNotComparable(STOCK), null);
  // One-off, cut, overdue and "check the figure".
  const flat = bars("2014-10", "2026-12", () => 20);
  const oneOff = summarise({ months: flat, events: [...quarterly(2015, 2026, () => 0.25), { day: "2026-06-20", amount: 9 }], today: TODAY });
  assert.deepEqual(traps(oneOff, 10 / 20, STOCK), ["special", "extreme"]);
  const cut = summarise({ months: flat, events: quarterly(2015, 2026, () => 0.25).map((e) => (e.day === "2026-11-10" ? { ...e, amount: 0.1 } : e)), today: TODAY });
  assert.deepEqual(traps(cut, 0.04, STOCK), ["cut"]);
  assert.deepEqual(traps(summarise({ months: flat, events: quarterly(2015, 2026, () => 0.25, 2), today: TODAY }), 0.01, STOCK), ["late"]);
  assert.deepEqual(traps(summarise({ months: flat, events: quarterly(2015, 2026, () => 0.25), today: TODAY }), 0.05, STOCK), []);
  const counts = viewCounts([row, reit, { ...row, s: "B", yT: 0.02, traps: [], check: "differs" }], 50, 20);
  assert.deepEqual([counts.listed, counts.read, counts.payers, counts.flagged, counts.withSec, counts.secAgrees, counts.secDiffers], [50, 20, 3, 2, 3, 2, 1]);
  near(counts.medianYield, 0.1);
});

test("a long silence with payments back at the old size is flagged as a gap, whichever it is; a fund's smaller payment is not a cut", () => {
  const flat = bars("2014-10", "2026-12", () => 20);
  // A monthly payer with nothing on file from February 2025 to November 2026 (seen on real data), then the old amount again.
  const monthly: DivEvent[] = [];
  for (let m = "2015-01"; m <= "2026-12"; m = monthAdd(m, 1)) if (m <= "2025-01" || m >= "2026-12") monthly.push({ day: `${m}-08`, amount: 0.25 });
  const s = summarise({ months: flat, events: monthly, today: TODAY });
  assert.deepEqual(s.gap, { from: "2025-01-08", to: "2026-12-08" });
  near(s.ttm, 0.25);
  const row = buildRow("HOLE", s, STOCK, { close: 20, day: "2026-12-11" });
  assert.deepEqual([row.traps, row.gap], [["gap"], ["2025-01-08", "2026-12-08"]]);
  assert.match(trapText("gap", row), /between 2025-01-08 and 2026-12-08.*Either the dividend was stopped for that time or the source is missing payments/);
  // An old gap (ended over three years ago) no longer touches the figures shown; a steady payer has none.
  const old = monthly.map((e) => e).filter((e) => e.day <= "2019-01-31" || e.day >= "2021-01-01");
  for (let m = "2025-02"; m <= "2026-11"; m = monthAdd(m, 1)) old.push({ day: `${m}-08`, amount: 0.25 });
  assert.equal(summarise({ months: flat, events: old, today: TODAY }).gap, null);
  assert.equal(summarise({ months: flat, events: quarterly(2015, 2026, () => 0.25), today: TODAY }).gap, null);
  // A fund's latest payment is 30% smaller: no "cut" flag and no "last raise" on a fund.
  const ev = quarterly(2015, 2026, () => 0.25).map((e) => (e.day === "2026-11-10" ? { ...e, amount: 0.175 } : e.day === "2026-08-10" ? { ...e, amount: 0.26 } : e));
  const f = summarise({ months: flat, events: ev, today: TODAY });
  near(f.cutPct, 0.175 / 0.26 - 1);
  assert.deepEqual(buildRow("FND", f, { name: "Income Fund", sector: "", kind: "Fund" }, { close: 20, day: "2026-12-11" }).traps, []);
  assert.equal(buildRow("FND", f, { name: "Income Fund", sector: "", kind: "Fund" }, { close: 20, day: "2026-12-11" }).raiseDay, null);
  assert.deepEqual(buildRow("STK", f, STOCK, { close: 20, day: "2026-12-11" }).traps, ["cut"]);
  assert.equal(buildRow("STK", f, STOCK, { close: 20, day: "2026-12-11" }).raiseDay, "2026-08-10");
});

test("the reader's order: never read first as listed, then the due ones oldest first; a payer is due sooner", () => {
  const now = Date.parse("2026-12-12T00:00:00Z");
  const days = (n: number) => now - n * 86_400_000;
  const have = new Map([
    ["PAY-OLD", { at: days(20), ok: true, payer: true }],
    ["PAY-NEW", { at: days(5), ok: true, payer: true }],
    ["NON-OLD", { at: days(70), ok: true, payer: false }],
    ["NON-MID", { at: days(20), ok: true, payer: false }],
    ["BAD", { at: days(4), ok: false, payer: false }],
  ]);
  assert.deepEqual(readOrder(["PAY-NEW", "NEVER-B", "NON-MID", "PAY-OLD", "NEVER-A", "NON-OLD", "BAD"], have, now), ["NEVER-B", "NEVER-A", "NON-OLD", "PAY-OLD", "BAD"]);
});

test("the filters: sector, structure, rhythm, yield, streak, flags and search; the streak as shown", () => {
  const flat = bars("2014-10", "2026-12", () => 20);
  const row = buildRow("STDY", summarise({ months: flat, events: quarterly(2015, 2026, (y) => 0.25 + (y - 2015) * 0.01), today: TODAY }), STOCK, { close: 20, day: "2026-12-11" });
  assert.equal(passes(row, NO_FILTERS), true);
  assert.equal(passes(row, { ...NO_FILTERS, sector: "Energy" }), false);
  assert.equal(passes(row, { ...NO_FILTERS, kind: "Fund" }), false);
  assert.equal(passes(row, { ...NO_FILTERS, freq: "monthly" }), false);
  assert.equal(passes(row, { ...NO_FILTERS, freq: "quarterly", yieldMin: "6" }), true);
  assert.equal(passes(row, { ...NO_FILTERS, yieldMin: "8" }), false);
  assert.equal(passes(row, { ...NO_FILTERS, streakMin: 10 }), true);
  assert.equal(passes(row, { ...NO_FILTERS, flags: "flagged" }), false);
  assert.equal(passes(row, { ...NO_FILTERS, flags: "clean", search: "steady" }), true);
  assert.equal(passes(row, { ...NO_FILTERS, search: "zzz" }), false);
  // tabs7: a run of 0 now reads "0" (a figure), not a dash.
  assert.deepEqual([streakText(0, false), streakText(7, false), streakText(10, true)], ["0", "7", "10+"]);
  assert.deepEqual([row.streak, row.streakPlus], [10, true]);
});

test("stage C: structure labels (REIT, BDC, MLP) from the exchange's industry, the legal form in the name and the BDC list; market value bands", () => {
  const stock = (name: string, extra: Partial<ListingInfo> = {}): ListingInfo => ({ name, sector: "", kind: "Stock", ...extra });
  assert.equal(formOf(stock("Realty Income Corporation")), "REIT");
  assert.equal(formOf(stock("AGNC Investment Corp.", { ind: "Real Estate Investment Trusts" })), "REIT", "the exchange's industry");
  assert.equal(formOf(stock("Ares Capital Corporation"), "ARCC"), "BDC");
  assert.equal(formOf(stock("Golub Capital BDC Inc.")), "BDC", "BDC in the name");
  assert.equal(formOf(stock("Enterprise Products Partners L.P.")), "MLP");
  assert.equal(formOf(stock("MPLX LP Common Units Representing Limited Partner Interests")), "MLP");
  // "Partners" alone names corporations; a homebuilder in the Real Estate sector is not a property trust.
  for (const n of ["PJT Partners Inc.", "Surgery Partners Inc.", "Coca-Cola Europacific Partners plc", "Construction Partners Inc."]) assert.equal(formOf(stock(n)), null, n);
  assert.equal(formOf(stock("Some Homes Inc.", { sector: "Real Estate", ind: "Homebuilding" })), null);
  assert.equal(payoutNotComparable(stock("Some Homes Inc.", { sector: "Real Estate", ind: "Homebuilding" })), null, "a homebuilder keeps its payout ratio");
  assert.equal(payoutNotComparable(stock("PJT Partners Inc.")), null, "a corporation named Partners keeps its payout ratio");
  assert.equal(payoutNotComparable(stock("Ares Capital Corporation"), "ARCC"), null, "a BDC's payout is shown on profit as filed");
  assert.equal(formOf({ name: "An Income Fund", kind: "Fund" }), null, "a fund carries no structure label");
  assert.equal(formOf({ name: "Enterprise Products Partners L.P.", kind: "Stock", form: null }), null, "a label already worked out is kept");
  assert.ok(BDC_SYMBOLS.size >= 30 && [...BDC_SYMBOLS].every((s) => /^[A-Z]{2,5}$/.test(s)));
  for (const f of ["REIT", "BDC", "MLP"] as const) assert.ok(FORM_TEXT[f].length > 80);
  // The row carries the label and size; filters by structure and size.
  const flat = bars("2014-10", "2026-12", () => 20);
  const s = summarise({ months: flat, events: quarterly(2015, 2026, () => 0.3), today: TODAY });
  const bdc = buildRow("ARCC", s, stock("Ares Capital Corporation", { cap: 15_000 }), { close: 20, day: "2026-12-11" });
  const plain = buildRow("STDY", s, { ...STOCK, cap: 1_200 }, { close: 20, day: "2026-12-11" });
  assert.deepEqual([bdc.form, bdc.cap, plain.form, plain.cap], ["BDC", 15_000, null, 1_200]);
  assert.equal(passes(bdc, { ...NO_FILTERS, form: "BDC" }), true);
  assert.equal(passes(plain, { ...NO_FILTERS, form: "BDC" }), false);
  assert.equal(passes(plain, { ...NO_FILTERS, form: "plain" }), true);
  assert.equal(passes(bdc, { ...NO_FILTERS, form: "plain" }), false);
  assert.equal(passes(bdc, { ...NO_FILTERS, cap: "large" }), true);
  assert.equal(passes(plain, { ...NO_FILTERS, cap: "small" }), true);
  assert.equal(passes({ ...plain, cap: undefined }, { ...NO_FILTERS, cap: "none" }), true, "a table built before stage C: size not on file");
  assert.deepEqual([capBand(250_000), capBand(10_000), capBand(2_000), capBand(1_999), capBand(null), capBand(0)], ["mega", "large", "mid", "small", "none", "none"]);
  assert.equal(CAP_BANDS[0][0], "");
});

// tabs8 (2026-12-19, dataaudit11 O2): "Highest yield now" was led by GMEX at 1,571,267% and PARA at 44,248%, both
// flagged "check the figure". Sorted by a yield, those rows go last, still listed and flagged.
test("a yield sort puts rows flagged check the figure last, still listed, in order", async () => {
  const { figureChecksLast } = await import("./dividends.ts");
  const rows = [
    { s: "GMEX", yT: 15712.67, traps: ["extreme"] as const },
    { s: "PARA", yT: 442.48, traps: ["extreme", "price-fell"] as const },
    { s: "OXLC", yT: 0.21, traps: ["price-fell"] as const },
    { s: "T", yT: 0.06, traps: [] as const },
  ].map((r) => ({ ...r, traps: [...r.traps] }));
  assert.deepEqual(figureChecksLast(rows, "yT").map((r) => r.s), ["OXLC", "T", "GMEX", "PARA"]);
  assert.deepEqual(figureChecksLast(rows, "yF").map((r) => r.s), ["OXLC", "T", "GMEX", "PARA"]);
  assert.deepEqual(figureChecksLast(rows, "streak").map((r) => r.s), ["GMEX", "PARA", "OXLC", "T"], "other sorts unchanged");
  assert.equal(figureChecksLast(rows, "yT").filter((r) => r.traps.includes("extreme")).length, 2, "still listed and flagged");
});

test("tabs17: a payer with a special every year still has its newest special marked when two specials sit among the four payments before it", () => {
  // The shape of RLI on the 2026-12-15 read: quarterly $0.15-0.18, a year-end special each year, some quarters missing
  // from the source, and the newest payment $3.18 ($0.18 + $3.00 special) on 2026-11-30. Before: the four payments
  // before it held two specials, their median was $1.17, and $3.18 read as a regular payment: "last raise +1,667%" and a
  // forward rate of 4 x $3.18 (20.9% on a $60.85 close).
  const ev = [
    ...quarterly(2021, 2023, () => 0.13),
    { day: "2024-02-28", amount: 0.145 }, { day: "2024-05-31", amount: 0.145 }, { day: "2024-08-30", amount: 0.145 }, { day: "2024-11-29", amount: 2.15 },
    { day: "2025-02-28", amount: 0.15 }, { day: "2025-12-01", amount: 2.16 },
    { day: "2026-03-02", amount: 0.16 }, { day: "2026-05-29", amount: 0.18 }, { day: "2026-11-30", amount: 3.18 },
  ];
  const r = rhythm(ev);
  const specials = r.payments.filter((p) => p.special).map((p) => p.day);
  assert.ok(specials.includes("2026-11-30"), `the newest special is marked: ${specials.join(", ")}`);
  assert.ok(specials.includes("2024-11-29") && specials.includes("2025-12-01"));
  assert.equal(r.freq, "quarterly");
  const s = summarise({ months: [], events: ev, today: "2026-12-15" });
  assert.equal(s.fwd != null ? Math.round(s.fwd * 100) / 100 : null, 0.72, "forward rate = 4 x the latest regular $0.18");
  assert.ok(!s.raise || s.raise.pct < 0.5, `no +1,667% raise: ${JSON.stringify(s.raise)}`);
  // A steady payer with one special is judged as before.
  const one = rhythm([...quarterly(2023, 2026, () => 0.5), { day: "2025-12-15", amount: 3 }]);
  assert.deepEqual(one.payments.filter((p) => p.special).map((p) => p.day), ["2025-12-15"]);
});
