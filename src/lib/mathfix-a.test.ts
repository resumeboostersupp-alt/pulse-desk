// The 2026-12-07 math fix for stocks and markets (briefs/mathfix-brief.md, area A): each test failed before its fix.
//
//   node --experimental-strip-types --test src/lib/mathfix-a.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bucketReadings, bucketsOf, headerFigures, volumeSoFar } from "./ticker-header.ts";
import { PAPER_START, paperComparison, stepPaper, type PaperStep } from "./paper-account.ts";
import { readExtended } from "./after-hours.ts";
import { easternToUtc } from "./outside/release-calendar.ts";
import { digestShares, sharesWithSplits, splitBetween, type FactsLike } from "./cheap-context.ts";
import { dilutionOf } from "./growth-row.ts";
import { expiryStats } from "./options-explorer.ts";
import { americanPrice, europeanPrice, impliedVolStyled, styleOf } from "./american-option.ts";
import { spotStraddle, expectedMoveAtSpot } from "./options-chain.ts";
import { sizePartLines } from "./catalyst-size.ts";
import { catalystSizeResults } from "./catalyst-size-results.ts";
import { placeboLine } from "./squeeze-rebuilt.ts";
import { squeezeRebuiltHistory } from "./squeeze-rebuilt-results.ts";
import { mathfixA } from "./mathfix-a-results.ts";
import type { FlowContract } from "./options-flow.ts";

const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");

// ------------------------------------------------------------------ 1. volume so far today

test("A1 volume: a running session's partial volume is shown but kept out of the scored volume bucket", () => {
  // Monday 2026-12-07, 11:00 New York: the session runs; 16:30: closed (settled 15 minutes after the close).
  const at11 = easternToUtc("2026-12-07", 11, 0);
  const at1630 = easternToUtc("2026-12-07", 16, 30);
  assert.equal(volumeSoFar("2026-12-07", at11), true);
  assert.equal(volumeSoFar("2026-12-07", at1630), false);
  assert.equal(volumeSoFar("2026-12-04", at11), false, "an older bar is a full day");
  // 31 daily bars, the newest dated 2026-12-07 with a third of the usual volume by 11:00.
  const bars = Array.from({ length: 31 }, (_, i) => ({ t: Date.UTC(2026, 10, 7 + i, 14, 30), c: 10, h: 10.5, l: 9.5, v: i === 30 ? 300 : 1000 }));
  const f = headerFigures(bars);
  assert.equal(f.day, "2026-12-07");
  assert.ok(Math.abs(f.volVsAvg! - 0.3) < 1e-9);
  assert.ok(!bucketsOf(bucketReadings(f, at11)).includes("volume-bottom"), "no 'half its usual volume or less' at 11:00");
  assert.ok(bucketsOf(bucketReadings(f, at1630)).includes("volume-bottom"), "after the close the full day is bucketed");
  const ui = src("../components/ticker-header.tsx");
  assert.match(ui, /Volume vs usual, so far today/);
  assert.match(ui, /bucketReadings\(f, Date\.now\(\)\)/);
});

// ------------------------------------------------------------------ 2. a month with no yardstick return

const names = ["S0", "S1"];
const first: PaperStep = { month: "2026-10", gross: 0, yardReturn: null, cost: 0.001, moved: [], holdings: names.map((symbol) => ({ symbol, weight: 0.5, close: 10 })), sells: [], buys: names.map((symbol) => ({ symbol, reason: "start" })) };
const step = (month: string, gross: number, yardReturn: number | null): PaperStep => ({ ...first, month, gross, yardReturn, cost: 0, buys: [] });

test("A2 paper account: a month with no measured yardstick is marked, left flat and left out of the comparison", () => {
  const a = stepPaper(null, first);
  const b = stepPaper(a, step("2026-11", 0.1, null)); // rule +10%, yardstick not measured
  const c = stepPaper(b, step("2026-12", 0.02, 0.05));
  assert.equal(b.months[1].measured, false);
  assert.equal(b.yard, a.yard, "the yardstick stays where it was");
  assert.equal(c.months[2].measured, true);
  const cmp = paperComparison(c);
  assert.deepEqual(cmp.skipped, ["2026-11"]);
  // Over the measured month only: the rule +2% against the yardstick +5% (before the first month's 0.1% cost).
  const start = a.balance;
  assert.ok(Math.abs(cmp.balance / PAPER_START - (start * 1.02) / start) < 1e-9);
  assert.ok(Math.abs(cmp.yard / PAPER_START - 1.05) < 1e-9);
  assert.ok(cmp.gap < 0, "behind the yardstick when the unmeasured +10% month is left out");
  assert.ok(c.balance - c.yard > 0, "the raw balances would have said ahead");
  // Months stored before the flag: a yardstick that did not move at all reads as not measured.
  assert.deepEqual(paperComparison({ start: PAPER_START, months: [{ month: "a", balance: 100, yard: 100 }, { month: "b", balance: 110, yard: 100 }, { month: "c", balance: 121, yard: 105 }] }).skipped, ["b"]);
  assert.match(src("../components/model-portfolio.tsx"), /not measured/);
  assert.match(src("../components/picks.tsx"), /not measured/);
});

// ------------------------------------------------------------------ 3. after-hours reference close

test("A3 after hours: a two-day series' fallback reference is the previous session's close, never the close two back", () => {
  const p = "2026-12-07";
  const d = "2026-12-08";
  const ts = (day: string, h: number, m: number) => easternToUtc(day, h, m) / 1000;
  // SPY read with range=2d: bars on p and d; Yahoo's regular-market day is already d (its time moved past p),
  // chartPreviousClose is the close BEFORE p (600), previousClose is p's close (610).
  const r = { meta: { regularMarketPrice: 612, regularMarketTime: ts(d, 9, 25), chartPreviousClose: 600, previousClose: 610 }, timestamp: [ts(p, 15, 55), ts(p, 19, 55), ts(d, 8, 0)], indicators: { quote: [{ close: [609, 611, 613] }] } };
  const x = readExtended("SPY", r, p, d, easternToUtc(d, 9, 26))!;
  assert.equal(x.ref, 610);
  // A d-only series (range=1d) with no previousClose: chartPreviousClose is p's close there.
  const one = { meta: { regularMarketPrice: 612, regularMarketTime: ts("2026-12-04", 16, 0), chartPreviousClose: 610 }, timestamp: [ts(d, 8, 0)], indicators: { quote: [{ close: [613] }] } };
  assert.equal(readExtended("ABC", one, p, d, easternToUtc(d, 9, 26))!.ref, 610);
  // A two-day series with only chartPreviousClose: no reference rather than the wrong one.
  const two = { meta: { regularMarketTime: ts("2026-12-04", 16, 0), chartPreviousClose: 600 }, timestamp: [ts(p, 19, 55), ts(d, 8, 0)], indicators: { quote: [{ close: [611, 613] }] } };
  assert.equal(readExtended("SPY", two, p, d, easternToUtc(d, 9, 26)), null);
});

// ------------------------------------------------------------------ 4. dilution across a split

const facts = (shares: Array<[string, number]>): FactsLike => ({ quarters: shares.map(([end, v]) => ({ end, sharesOutstanding: v, operatingCashFlow: -1, cash: 10 })), shares: null, latest: { end: shares[shares.length - 1][0], cash: 10 } });

test("A4 dilution: a split between the two counts says 'split, can't compare', never '+100% in a year'", () => {
  const split = [{ day: "2026-03-02", numerator: 2, denominator: 1, reverse: false }];
  const d = digestShares(facts([["2025-09-30", 50e6], ["2026-09-30", 101e6]]), split)!;
  assert.equal(d.growth, null);
  assert.deepEqual(d.split, { day: "2026-03-02", ratio: "2:1", suspected: false });
  assert.ok(Math.abs(d.growthAsRegistered! - 1.02) < 1e-9, "the forward record's registered input is kept");
  assert.equal(dilutionOf(d)!.note, "split, can't compare");
  // Chart known, no split in the window: a real +60% stays.
  assert.ok(Math.abs(digestShares(facts([["2025-09-30", 50e6], ["2026-09-30", 80e6]]), [])!.growth! - 0.6) < 1e-9);
  // No chart: a ratio within 1.5% of a split factor is suspected (3:2, 10:1, 1:8), others are not.
  assert.equal(splitBetween("a", "b", 1.5, null)?.ratio, "3:2");
  assert.equal(splitBetween("a", "b", 9.9, null)?.ratio, "10:1");
  assert.equal(splitBetween("a", "b", 0.125, null)?.ratio, "1:8");
  assert.equal(splitBetween("a", "b", 1.6, null), null);
  // A stored digest re-checked against the chart on the page.
  const old = { ...digestShares(facts([["2025-09-30", 50e6], ["2026-09-30", 150e6]]), [])!, split: undefined, growthAsRegistered: undefined };
  const fixed = sharesWithSplits(old, [{ day: "2026-01-05", numerator: 3, denominator: 1, reverse: false }])!;
  assert.equal(fixed.growth, null);
  assert.equal(fixed.split?.ratio, "3:1");
});

// ------------------------------------------------------------------ 5. put/call open interest coverage, 8. straddle at the spot

const fc = (type: "C" | "P", strike: number, bid: number, ask: number, oi: number | null): FlowContract => ({ id: `X${type}${strike}`, expiry: "2027-01-15", type, strike, bid, ask, last: null, volume: 10, openInterest: oi, iv: null, change: null }) as FlowContract;

test("A5 options explorer: Nasdaq's \"--\" open interest counts as none open, as the options card counts it (sig10)", () => {
  const half = [fc("C", 10, 1, 1.1, 100), fc("P", 10, 1, 1.1, null), fc("C", 11, 0.5, 0.6, 50), fc("P", 11, 1.5, 1.6, null)];
  const [s] = expiryStats(half, 10, "2026-12-07", 0.04);
  assert.equal(s.oiCoverage, 0.5);
  // Before (mathfix A5, the 80% rule of Alpaca's snapshots): null and "not enough open-interest data".
  assert.equal(s.callOi, 150);
  assert.equal(s.putOi, 0);
  const full = half.map((c) => ({ ...c, openInterest: c.openInterest ?? 20 }));
  const [t] = expiryStats(full, 10, "2026-12-07", 0.04);
  assert.equal(t.callOi, 150);
  assert.equal(t.putOi, 40);
  assert.equal(expiryStats([], 10, "2026-12-07", 0.04).length, 0);
  assert.doesNotMatch(src("../components/options-explorer.tsx"), /not enough open-interest data/);
});

test("A8 straddle: priced at the spot (interpolated, or less the in-the-money leg's exercise value)", () => {
  // Spot 10.4 between strikes 10 (straddle 1.20) and 11 (straddle 1.10): 1.20 + 0.4 x (1.10 - 1.20) = 1.16.
  const at = spotStraddle([{ strike: 10, straddle: 1.2 }, { strike: 11, straddle: 1.1 }], 10.4)!;
  assert.equal(at.method, "interpolated");
  assert.ok(Math.abs(at.dollars - 1.16) < 1e-9);
  // Only one strike, 10, with spot 10.4: the straddle less the call's exercise value 0.4.
  const one = spotStraddle([{ strike: 10, straddle: 1.2 }], 10.4)!;
  assert.equal(one.method, "less exercise value");
  assert.ok(Math.abs(one.dollars - 0.8) < 1e-9);
  assert.equal(spotStraddle([{ strike: 10, straddle: 1.2 }], 10)!.method, "at the strike");
  // Three strikes around the spot: a quadratic through them, exact for a straddle curved like 1 + 0.1 (K - 10)^2.
  const curve = (k: number) => 1 + 0.1 * (k - 10) ** 2;
  const q = spotStraddle([9, 10, 11, 12].map((k) => ({ strike: k, straddle: curve(k) })), 10.4)!;
  assert.equal(q.method, "interpolated");
  assert.ok(Math.abs(q.dollars - curve(10.4)) < 1e-12, `${q.dollars}`);
  const [s] = expiryStats([fc("C", 10, 1.0, 1.1, 1), fc("P", 10, 0.6, 0.7, 1), fc("C", 11, 0.5, 0.6, 1), fc("P", 11, 1.1, 1.2, 1)], 10.4, "2026-12-07", 0.04);
  assert.ok(Math.abs(s.straddleAtStrike! - 1.7) < 1e-9, "the raw 10-strike straddle");
  // The 11 strike's straddle is 0.55 + 1.15 = 1.70 too, so the interpolated figure is 1.70.
  assert.equal(s.straddleMethod, "interpolated");
  assert.ok(Math.abs(s.straddle! - 1.7) < 1e-9);
  const rows = [{ strike: 10, call: { bid: 1.0, ask: 1.1 }, put: { bid: 0.6, ask: 0.7 } }, { strike: 11, call: { bid: 0.4, ask: 0.5 }, put: { bid: 1.0, ask: 1.1 } }] as never;
  const m = expectedMoveAtSpot(rows, 10.4)!;
  assert.ok(Math.abs(m.dollars - (1.7 + 0.4 * (1.5 - 1.7))) < 1e-9);
});

// ------------------------------------------------------------------ 6. 52-week labels

test("A6 52-week labels say which: the header's range is intraday, the stats block's high and low are closes", () => {
  assert.match(src("../components/ticker-header.tsx"), /52-week range \(intraday\)/);
  const desk = src("../components/desk.tsx");
  assert.match(desk, /high \(closes\)`/);
  assert.match(desk, /low \(closes\)`/);
});

// ------------------------------------------------------------------ 7. American implied volatility

test("A7 American options: CRR binomial matches textbook values; IV no longer reads early exercise as volatility", () => {
  // Hull, Options, Futures and Other Derivatives (Example 21.1 / Figure 21.4): American put S=K=50, r=10%, sigma=40%,
  // 5 months; the tree converges to about 4.28 (500 steps 4.283), the European put is 4.08.
  assert.ok(Math.abs(americanPrice("P", 50, 50, 5 / 12, 0.4, 0.1, 0, 500) - 4.283) < 0.003);
  assert.ok(Math.abs(americanPrice("P", 50, 50, 5 / 12, 0.4, 0.1) - 4.28) < 0.01, "200 steps");
  assert.ok(Math.abs(europeanPrice("P", 50, 50, 5 / 12, 0.4, 0.1) - 4.076) < 0.002);
  // Hull Example 15.6: European call S=42, K=40, r=10%, sigma=20%, 6 months = 4.76.
  assert.ok(Math.abs(europeanPrice("C", 42, 40, 0.5, 0.2, 0.1) - 4.76) < 0.005);
  // No dividend: an American call equals the European call (never exercised early).
  assert.ok(Math.abs(americanPrice("C", 42, 40, 0.5, 0.2, 0.1) - 4.76) < 0.02);
  // Round trip, and a deep in-the-money put's IV is lower under the American price than the European one.
  const p = americanPrice("P", 40, 50, 60 / 365, 0.5, 0.05);
  assert.ok(Math.abs(impliedVolStyled("P", p, 40, 50, 60, 0.05)! - 0.5) < 0.002);
  const am = impliedVolStyled("P", 10.5, 40, 50, 60, 0.05)!;
  const eu = impliedVolStyled("P", 10.5, 40, 50, 60, 0.05, 0, "european")!;
  assert.ok(am < eu, `American ${am} vs European ${eu}`);
  // A price at or below exercise value has no volatility to read.
  assert.equal(impliedVolStyled("P", 9.9, 40, 50, 60, 0.05), null);
  assert.equal(styleOf("SPX"), "european");
  assert.equal(styleOf("SOFI"), "american");
});

// ------------------------------------------------------------------ 9. catalysts: both parts visible, Part B with its caveat and net check

test("A9 catalysts: Part A and Part B are both stated; Part B carries its caveat and the registered net check", () => {
  const l = sizePartLines(catalystSizeResults, mathfixA.catalystNet);
  assert.match(l.partA, /^Part A, passed: .*20-day volatility/);
  assert.match(l.partB, /^Part B, passed: .*median past report move/);
  assert.match(l.caveat, /even more in weeks with no report/);
  assert.match(l.caveat, /general/);
  assert.match(l.net!, /2026-12-07-catalyst-size-partb-net/);
  assert.match(l.net!, new RegExp(mathfixA.catalystNet.verdict));
  assert.equal(catalystSizeResults.verdict, "passed", "Part B's own verdict is unchanged");
  const ui = src("../components/catalysts.tsx");
  assert.match(ui, /<SizeParts className="mt-1" \/>/);
  assert.match(ui, /SIZE_PARTS\.caveat/);
});

// ------------------------------------------------------------------ 10. the squeeze placebo that can fire

test("A10 squeeze: the old empty placebo is named as unable to fail; the registered placebo is shown beside it", () => {
  assert.equal(squeezeRebuiltHistory.placebo.early.t, null, "the old placebo produced no statistic");
  const line = placeboLine(squeezeRebuiltHistory, mathfixA.squeezePlacebo);
  assert.match(line, /could not run/);
  assert.match(line, /2026-12-07-squeeze-rebuilt-placebo-v2/);
  assert.match(line, new RegExp(`; ${mathfixA.squeezePlacebo.verdict}\\.`));
  assert.equal(squeezeRebuiltHistory.verdict, "passed", "the old verdict is unchanged");
  assert.match(src("../components/squeeze-watch.tsx"), /placeboLine\(RB, mathfixA\.squeezePlacebo\)/);
});
