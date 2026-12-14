// dataaudit3 stage A (2026-12-14): the open items dataaudit2 left. Written before the fixes (each failed first).
//
//   node --experimental-strip-types --test src/lib/dataaudit3.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { futuresPrior, futuresTradeDate } from "./futures-prior.ts";
import { COMMODITIES, buildCurve, commodityById, curveSymbols } from "./outside/commodities.ts";
import { rollDays, rollWindows } from "./futures-roll.ts";
import { pairedMoves, sensRow } from "./commodity-companies.ts";
import { changeText, isTreasuryYield, yieldBp } from "./yield-change.ts";
import { kalshiOrderFee, kalshiRateOf, kalshiSeriesRate } from "./bets.ts";
import { takerFeeOne } from "./bets-strategy.ts";
import { feePerShare } from "./bet-value.ts";
import { kalshiFeeCents, spreadAfterFees } from "./bets-board.ts";

const near = (a: number | null | undefined, b: number, eps = 1e-6) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} ≈ ${b}`);
const fx = JSON.parse(readFileSync(new URL("./__fixtures__/dataaudit3/futures-after-settlement.json", import.meta.url), "utf8")) as {
  poll: Record<string, { regularMarketPrice: number; chartPreviousClose: number; regularMarketTime: number }>;
  daily: Record<string, { t: number[]; c: Array<number | null> }>;
};
const barsOf = (s: string) => fx.daily[s].t.map((t, i) => ({ t: t * 1000, c: fx.daily[s].c[i] as number })).filter((b) => b.c > 0);
const READ_AT = Date.parse("2026-12-14T01:40:00Z");

// ------------------------------------------------------------------ 1. futures "vs prior close" after settlement

test("item 1: a future's trade date runs from 18:00 New York time to 18:00 the next day", () => {
  assert.equal(futuresTradeDate(Date.parse("2026-12-11T19:19:59Z")), "2026-12-11"); // Fri 14:19 ET
  assert.equal(futuresTradeDate(Date.parse("2026-12-13T23:10:00Z")), "2026-12-14"); // Sun 18:10 ET opens Monday
  assert.equal(futuresTradeDate(Date.parse("2026-12-11T05:00:00Z")), "2026-12-11"); // Yahoo's daily bar stamp
  assert.equal(futuresTradeDate(Date.parse("2026-07-10T21:30:00Z")), "2026-07-10"); // summer: 17:30 EDT, still Friday
  assert.equal(futuresTradeDate(Date.parse("2026-07-10T22:05:00Z")), "2026-07-11"); // 18:05 EDT
});

test("item 1: cotton after its session (Yahoo's poll says -0.17% from the same day's last trade): the prior settlement from the daily bars, +1.03%", () => {
  const q = fx.poll["CT=F"];
  // The poll's own figure: the settlement against the same session's last trade.
  near(q.regularMarketPrice / q.chartPreviousClose - 1, 92.23 / 92.39 - 1);
  const got = futuresPrior({ bars: barsOf("CT=F"), price: q.regularMarketPrice, priceAt: q.regularMarketTime * 1000, now: READ_AT, yahooPrev: q.chartPreviousClose });
  assert.ok(got);
  near(got.prior, 91.29, 1e-6);
  assert.equal(got.from, "bars");
  assert.equal(got.day, "2026-12-10");
  near(q.regularMarketPrice / got.prior - 1, 0.010297, 1e-5);
});

test("item 1: corn and the S&P future while trading keep Yahoo's previous close (the bars' prior is the old contract for corn)", () => {
  for (const s of ["ZC=F", "ES=F"]) {
    const q = fx.poll[s];
    const got = futuresPrior({ bars: barsOf(s), price: q.regularMarketPrice, priceAt: q.regularMarketTime * 1000, now: READ_AT, yahooPrev: q.chartPreviousClose });
    assert.ok(got, s);
    assert.equal(got.prior, q.chartPreviousClose, s);
    assert.equal(got.from, "yahoo", s);
  }
});

test("item 1: no bar for the price's own session, or a bar off the price (a roll), keeps Yahoo's figure", () => {
  const bars = barsOf("CT=F");
  const q = fx.poll["CT=F"];
  // The newest bar is from another contract (5% off the price): not trusted.
  const off = bars.map((b, i) => (i === bars.length - 1 ? { ...b, c: b.c * 1.05 } : b));
  assert.equal(futuresPrior({ bars: off, price: q.regularMarketPrice, priceAt: q.regularMarketTime * 1000, now: READ_AT, yahooPrev: q.chartPreviousClose })?.from, "yahoo");
  assert.equal(futuresPrior({ bars: bars.slice(0, -1), price: q.regularMarketPrice, priceAt: q.regularMarketTime * 1000, now: READ_AT, yahooPrev: q.chartPreviousClose })?.from, "yahoo");
  assert.equal(futuresPrior({ bars: [], price: 1, priceAt: READ_AT, now: READ_AT, yahooPrev: null }), null);
});

// ------------------------------------------------------------------ 2. the curve's front month is past first notice

test("item 2: in mid-December corn's curve starts at March, not the December contract in delivery", () => {
  const now = Date.parse("2026-12-13T15:00:00Z");
  assert.equal(curveSymbols(commodityById("ZC")!, now)[0].label, "Mar 2027");
  assert.equal(curveSymbols(commodityById("GC")!, now)[0].label, "Feb 2027");
  assert.equal(curveSymbols(commodityById("CL")!, now)[0].label, "Jan 2027");
  // Cash-settled contracts have no delivery: the month itself stays the front until it expires.
  assert.equal(curveSymbols(commodityById("HE")!, Date.parse("2026-12-03T15:00:00Z"))[0].label, "Dec 2026");
  // Before December's first notice (the last business day of November) December is still the front.
  assert.equal(curveSymbols(commodityById("ZC")!, Date.parse("2026-11-20T15:00:00Z"))[0].label, "Dec 2026");
});

test("item 2: a December corn close in the answer does not become the curve's front", () => {
  const now = Date.parse("2026-12-13T15:00:00Z");
  const t = Date.parse("2026-12-11T05:00:00Z");
  const closes = new Map([
    ["ZCZ26.CBT", [{ t, c: 444.5 }]],
    ["ZCH27.CBT", [{ t, c: 460.25 }]],
    ["ZCK27.CBT", [{ t, c: 468 }]],
  ]);
  const curve = buildCurve(commodityById("ZC")!, closes, now);
  assert.equal(curve?.points[0].label, "Mar 2027");
  near(curve?.frontToNext ?? null, Math.round((468 / 460.25 - 1) * 1e4) / 1e4);
});

// ------------------------------------------------------------------ 3. roll days out of beta and correlation

test("item 3: roll windows follow each listed month (corn: five a year), and none for a fund", () => {
  const w = rollWindows("ZC=F", "2026-01-01", "2026-12-31");
  assert.equal(w.length, 5);
  assert.deepEqual(rollWindows("URNM", "2026-01-01", "2026-12-31"), []);
  // Crude: one a month, plus January 2027's, which opens on 2026-12-15.
  assert.equal(rollWindows("CL=F", "2026-01-01", "2026-12-31").length, 13);
});

test("item 3: a 6% roll jump each listed month no longer drags the measured beta (synthetic: true beta 0.5)", () => {
  // 300 weekdays; the commodity moves with seeded noise, the share 0.5 x the commodity + noise, and the commodity's
  // front-month series jumps 6% on the first session after each roll (the gap between two contract months).
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) - 0.5;
  const days: string[] = [];
  for (let t = Date.parse("2025-10-01T12:00:00Z"); days.length < 300; t += 86400_000) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) days.push(d.toISOString().slice(0, 10));
  }
  const windows = rollWindows("ZC=F", days[0], days[days.length - 1]);
  const rollAt = new Set(windows.map((w) => days.find((d) => d > w.from && d >= w.mid)!));
  let c = 100, a = 50, m = 4000;
  const series = [], share = [], market = [];
  for (const d of days) {
    const x = rnd() * 0.03;
    c *= Math.exp(x + (rollAt.has(d) ? 0.06 : 0));
    a *= Math.exp(0.5 * x + rnd() * 0.02);
    m *= Math.exp(rnd() * 0.01);
    series.push({ d, c }), share.push({ d, c: a }), market.push({ d, c: m });
  }
  const raw = sensRow(share, series, market);
  const clean = sensRow(share, series, market, "ZC=F");
  assert.ok(raw.long && clean.long);
  // The rule finds exactly the planted roll days, so the figure equals the one measured without them.
  const moves0 = pairedMoves(share, series, market);
  const found = rollDays("ZC=F", moves0.days, moves0.b);
  assert.deepEqual([...found].sort(), [...rollAt].filter((d) => d && d <= moves0.days[moves0.days.length - 1]).sort());
  assert.ok(Math.abs(raw.long.beta - clean.long.beta) > 0.1, `the roll jumps bias the raw beta (${raw.long.beta} vs ${clean.long.beta})`);
  assert.ok(Math.abs(clean.long.beta - 0.5) < 2.5 * clean.long.se, `roll days out: ${clean.long.beta} ± ${clean.long.se}`);
  assert.equal(clean.rollDays, found.size);
  // A fund series is untouched.
  assert.deepEqual(sensRow(share, series, market, "URNM").long, raw.long);
  // The rule only drops a window's one jump day when it stands out: the plain moves stay.
  const moves = pairedMoves(share, series, market);
  assert.ok(rollDays("ZC=F", moves.days, moves.b).size <= windows.length);
});

// ------------------------------------------------------------------ 4. Treasury yields in basis points

test("item 4: a yield's change is in basis points of the level, not a percent of it", () => {
  assert.equal(isTreasuryYield("^TNX"), true);
  assert.equal(isTreasuryYield("^GSPC"), false);
  near(yieldBp(4.4, 0.1), 40, 1e-9); // 4.0% -> 4.4%: +40 bp (the board said +10.0%)
  assert.equal(changeText("^TNX", 4.4, 0.1, (x) => `${(x * 100).toFixed(2)}%`), "+40.0 bp");
  assert.equal(changeText("^IRX", 3.6, -0.0055, (x) => `${(x * 100).toFixed(2)}%`), "-2.0 bp");
  assert.equal(changeText("^GSPC", 6000, 0.01, (x) => `${(x * 100).toFixed(2)}%`), "1.00%");
  assert.equal(changeText("^TNX", null, 0.01, (x) => `${x}`), "–");
});

// ------------------------------------------------------------------ 5. Kalshi's fee by series

test("item 5: a series' published fee type and multiplier give its rate (index series charge half)", () => {
  near(kalshiSeriesRate({ feeType: "quadratic", feeMultiplier: 0.5 }) ?? NaN, 0.035);
  near(kalshiSeriesRate({ feeType: "quadratic_with_maker_fees", feeMultiplier: 1 }) ?? NaN, 0.07);
  assert.equal(kalshiSeriesRate({ feeType: "fee_free", feeMultiplier: 1 }), 0);
  assert.equal(kalshiSeriesRate({ feeType: "quadratic", feeMultiplier: 0 }), 0);
  // A fee shape the site cannot cost: no rate, so the standard one is assumed and said.
  assert.equal(kalshiSeriesRate({ feeType: "flat", feeMultiplier: 1 }), null);
  assert.equal(kalshiSeriesRate({ feeType: "", feeMultiplier: null }), null);
  assert.equal(kalshiRateOf(null), 0.07);
  assert.equal(kalshiRateOf(0.035), 0.035);
  assert.equal(kalshiRateOf(0), 0);
  assert.equal(kalshiRateOf(5), 0.07);
});

test("item 5: every Kalshi fee formula uses the market's own rate (S&P 500 series: 0.035)", () => {
  // One contract at 50 cents: 0.07 x 0.25 = 1.75 -> 2 cents; 0.035 x 0.25 = 0.875 -> 1 cent.
  assert.equal(takerFeeOne("kalshi", 0.5, null), 0.02);
  assert.equal(takerFeeOne("kalshi", 0.5, 0.035), 0.01);
  assert.equal(takerFeeOne("kalshi", 0.5, 0), 0);
  // A hundred contracts: 175 cents vs 88 cents, per share.
  near(feePerShare("kalshi", 0.5, null), 0.0175);
  near(feePerShare("kalshi", 0.5, 0.035), 0.0088);
  near(spreadAfterFees("kalshi", 0.49, 0.51, 0.035) ?? NaN, 0.02 + 0.01 + 0.01);
  assert.deepEqual(kalshiFeeCents(0.5, 0.035), [{ contracts: 1, cents: 1 }, { contracts: 10, cents: 9 }, { contracts: 100, cents: 88 }]);
  assert.deepEqual(kalshiFeeCents(0.5), [{ contracts: 1, cents: 2 }, { contracts: 10, cents: 18 }, { contracts: 100, cents: 175 }]);
  assert.equal(kalshiOrderFee(0.5, 100, 0.035), 0.88);
});

test("commodity list unchanged by these fixes", () => {
  assert.equal(COMMODITIES.length, 30);
});

test("item 5: each stored Kalshi row takes its series' rate; Polymarket rows and unread series are left alone", async () => {
  const { applySeriesFees } = await import("./bets.ts");
  const { seriesOf } = await import("./best-bets.ts");
  const rows = [
    { venue: "kalshi", id: "KXINX-26DEC31H1600-B6000", eventId: "KXINX-26DEC31H1600", feeRate: null as number | null },
    { venue: "kalshi", id: "KXFED-27JAN-T4.00", eventId: "KXFED-27JAN", feeRate: null as number | null },
    { venue: "kalshi", id: "KXFREE-1", eventId: "KXFREE-1", feeRate: 0.07 as number | null },
    { venue: "polymarket", id: "123", eventId: "9", feeRate: 0.04 as number | null },
  ];
  applySeriesFees(rows, { KXINX: { r: 0.035 }, KXFREE: { r: 0 } }, seriesOf);
  assert.deepEqual(rows.map((r) => r.feeRate), [0.035, null, 0, 0.04]);
});
