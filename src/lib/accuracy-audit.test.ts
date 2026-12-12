// Accuracy audit (2026-12-07): one case per display or formula defect found, each failing before its fix.
//   node --experimental-strip-types --test src/lib/accuracy-audit.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { driverCards, type DriverInputs } from "./coin-drivers.ts";
import { rangeStats, shownGapPts, signedPct, yearBarsOf, yearWindowLabel } from "./desk-figures.ts";
import { regime } from "./indicators.ts";
import { pctCh } from "./outside/crypto-sweep2.ts";
import { painScenarios } from "./squeeze.ts";
import { growthSummary, type Facts } from "./cheap-growth.ts";

const DAY = 86_400_000;
const T0 = Date.parse("2025-01-01T21:00:00Z");

test("coin pages: TFTC ETF flows are dollars, shown as $B/$M, never multiplied by a million or suffixed M", () => {
  const i: DriverInputs = { coin: "BTC", today: "2026-12-07", etf: { sum5: -1_234_000_000, sum20: 3_456_700_000, through: "2026-12-04" }, etfAt: "2026-12-05T00:00:00Z" };
  const card = driverCards(i, null).find((c) => c.id === "institutional")!;
  const r = card.readings.find((x) => x.label === "US spot ETF flows, 5 and 20 days")!;
  assert.equal(r.value, "−$1.23B · $3.46B (through 2026-12-04)", "was $-1234000000M · $3456700000M, then $-1.23B (dataaudit W14)");
  assert.ok(card.bearish.includes("Spot ETFs lost $1.23B over 5 days"), `got ${card.bearish.join(" | ")}`);
});

test("year length by market: coins 365 days, currencies 260 weekdays, stocks and futures 252 sessions", () => {
  assert.equal(yearBarsOf("crypto"), 365);
  assert.equal(yearBarsOf("fx"), 260);
  assert.equal(yearBarsOf("equity"), 252);
  assert.equal(yearBarsOf("futures"), 252);
  assert.equal(yearWindowLabel(252, 252), "52-week");
  assert.equal(yearWindowLabel(300, 365, "day"), "300-day", "300 daily coin bars are not 52 weeks");
});

test("chart regime: a coin's swing is annualised by sqrt(365) and its year is 365 bars", () => {
  // Alternating ±2% log moves: daily standard deviation about 2%.
  const closes: number[] = [100];
  for (let k = 1; k < 400; k++) closes.push(closes[k - 1] * Math.exp(k % 2 ? 0.02 : -0.02));
  const stock = regime(closes, closes, closes);
  const coin = regime(closes, closes, closes, 365);
  assert.ok(stock.vol20 != null && coin.vol20 != null);
  assert.ok(Math.abs(coin.vol20 / stock.vol20 - Math.sqrt(365 / 252)) < 1e-9, "coins were annualised with sqrt(252), about 17% too low");
  // A peak 300 bars back is inside a coin's year but outside 252 sessions.
  const peaked = closes.map((c, k) => (k === closes.length - 300 ? c * 2 : c));
  assert.ok(regime(peaked, peaked, peaked, 365).drawdown! < regime(peaked, peaked, peaked).drawdown!);
});

test("52-week high and low: a coin's covers 365 daily bars, a stock's 252 sessions", () => {
  const closes = Array.from({ length: 400 }, (_, k) => 100 + k);
  const bars = closes.map((c, k) => ({ t: T0 + k * DAY, c }));
  assert.equal(rangeStats(bars)!.low, 248);
  assert.equal(rangeStats(bars)!.sessions, 252);
  const coin = rangeStats(bars, null, 365)!;
  assert.equal(coin.low, 135, "the last 365 bars start at index 35");
  assert.equal(coin.sessions, 365);
});

test("DefiLlama stablecoin changes keep two decimals (the one-day change is shown to 0.01)", () => {
  assert.equal(pctCh(1.0013, 1), 0.13, "was 0.1, shown as +0.10%");
  assert.equal(pctCh(0.993, 1), -0.7);
  assert.equal(pctCh(1, 0), null);
});

test("a gap beside two rounded chances is the gap between the rounded figures, signed", () => {
  assert.equal(shownGapPts(0.674, 0.635), "+3", "67% and 64% read 4 pts from the raw gap");
  assert.equal(shownGapPts(0.515, 0.484), "+4", "52% and 48% read +3 from the raw gap");
  assert.equal(shownGapPts(0.30, 0.33), "−3");
  assert.equal(shownGapPts(0.501, 0.499), "0");
});

test("CFTC net positions as a share of open interest keep their sign", () => {
  assert.equal(signedPct(-0.123), "−12.3%");
  assert.equal(signedPct(0.045), "+4.5%");
});

test("short-seller pain: a short opened at the VWAP gains 1 − close / VWAP", () => {
  const days = Array.from({ length: 100 }, () => ({ close: 50, volume: 100 }));
  assert.ok(Math.abs(painScenarios(days, 100)[0].shortsPnL! - -1) < 1e-12, "the stock doubling loses the short 100%, not 50%");
  assert.ok(Math.abs(painScenarios(days, 40)[0].shortsPnL! - 0.2) < 1e-12, "50 to 40 is a 20% gain, not 25%");
});

test("revenue change from a rounded year-ago figure is said as a range, not its most generous end", () => {
  // ALEC on 2026-12-04 (the site's own /api/snapshot): $162.9 million against a year-ago quarter published as "$3(m)".
  const f: Facts = {
    latestEnd: "2026-09-30", ageDays: 65, revenue: 162_866_000, yearAgo: 3_000_000, yoy: 53.288666666666664, yoyLo: 39.7165, yoyHi: 53.288666666666664,
    rises: 3, risesLo: 3, risesHi: 3, steps: 4, ttm: 173_469_000, ttmLo: 173_469_000, ttmHi: 173_469_000, firstRevenue: false,
    cash: 138_697_000, burn: 24_154_000, runway: 5.742195909580194, noBurn: false, exact: false,
  };
  assert.match(growthSummary(f, null), /^Revenue up 3972% to 5329% on a year ago,/, "was: Revenue up about 5329%");
  assert.match(growthSummary({ ...f, yoy: -0.08, yoyLo: -0.1, yoyHi: -0.05 }, null), /^Revenue down 5% to 10% on a year ago/);
  assert.match(growthSummary({ ...f, yoy: 0.02, yoyLo: -0.01, yoyHi: 0.03 }, null), /^Revenue between down 1% and up 3% on a year ago/);
  assert.match(growthSummary({ ...f, exact: true, yoy: 0.25, yoyLo: 0.25, yoyHi: 0.25 }, null), /^Revenue up 25% on a year ago/);
});
