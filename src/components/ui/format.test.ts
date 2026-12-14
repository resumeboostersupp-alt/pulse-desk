//   node --experimental-strip-types --test src/components/ui/format.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { agoShort, arrowFor, fmtCompact, fmtInt, fmtPct, fmtPrice, fmtUsd, fundLabel, isIndexFund, marketClock, toneOf } from "./format.ts";

test("prices: four decimals under 20, two from 20, separators, true minus, dash for missing", () => {
  assert.equal(fmtPrice(721.14), "721.14");
  assert.equal(fmtPrice(1.08345), "1.0835");
  assert.equal(fmtPrice(98765.4), "98,765.40");
  assert.equal(fmtPrice(-3.5), "−3.5000");
  assert.equal(fmtPrice(12.5, 2), "12.50");
  assert.equal(fmtPrice(null), "–");
  assert.equal(fmtPrice(Number.NaN), "–");
});

test("percents carry their sign; zero has none", () => {
  assert.equal(fmtPct(0.0123), "+1.23%");
  assert.equal(fmtPct(-0.004), "−0.40%");
  assert.equal(fmtPct(0), "0.00%");
  assert.equal(fmtPct(-0.00001), "0.00%");
  assert.equal(fmtPct(0.5, 0), "+50%");
  assert.equal(fmtPct(undefined), "–");
});

test("counts and big numbers", () => {
  assert.equal(fmtInt(1234567), "1,234,567");
  assert.equal(fmtInt(-12.4), "−12");
  assert.equal(fmtCompact(999), "999");
  assert.equal(fmtCompact(1234), "1.2K");
  assert.equal(fmtCompact(1_200_000_000), "1.2B");
  assert.equal(fmtCompact(3.4e12), "3.4T");
  assert.equal(fmtCompact(2_000_000), "2M");
  // Carried up like any other: 999,950 is written as 1,000,000 is ("1M", as 2,000,000 is "2M"; math audit 3).
  assert.equal(fmtCompact(999_950), "1M");
  assert.equal(fmtCompact(-4_500_000), "−4.5M");
  assert.equal(fmtUsd(1.2e9), "$1.2B");
  assert.equal(fmtUsd(-3e6), "−$3M");
  assert.equal(fmtUsd(950), "$950");
  assert.equal(fmtCompact(null), "–");
});

test("tone and arrow follow the sign", () => {
  assert.equal(toneOf(0.1), "up");
  assert.equal(toneOf(-0.1), "down");
  assert.equal(toneOf(0), "flat");
  assert.equal(toneOf(null), "flat");
  assert.equal(arrowFor(2), "▲");
  assert.equal(arrowFor(-2), "▼");
  assert.equal(arrowFor(0), "");
});

test("a fund named after its index says it is the fund", () => {
  assert.equal(fundLabel("SPY", "S&P 500"), "S&P 500 fund");
  assert.equal(fundLabel("QQQ", "Nasdaq 100"), "Nasdaq 100 fund");
  assert.equal(fundLabel("IWM", "Russell 2000"), "Russell 2000 fund");
  assert.equal(fundLabel("DIA", "Dow"), "Dow fund");
  // A name that already says what it is stays.
  assert.equal(fundLabel("SPY", "SPDR S&P 500 ETF Trust"), "SPDR S&P 500 ETF Trust");
  // Not a fund: untouched (the index itself, a future).
  assert.equal(fundLabel("^GSPC", "S&P 500"), "S&P 500");
  assert.equal(fundLabel("ES=F", "S&P futures"), "S&P futures");
  assert.equal(isIndexFund("spy"), true);
  assert.equal(isIndexFund("AAPL"), false);
});

test("market clock follows the exchange calendar", () => {
  // Monday 2026-12-07 10:00 ET (15:00 UTC): open, closes 4:00 PM.
  const open = marketClock(Date.parse("2026-12-07T15:00:00Z"));
  assert.equal(open.open, true);
  assert.equal(open.detail, "Closes 4:00 PM ET");
  // Same day 8:00 PM ET: closed, opens Tuesday.
  const evening = marketClock(Date.parse("2026-12-08T01:00:00Z"));
  assert.equal(evening.open, false);
  assert.equal(evening.detail, "Opens Tue 9:30 AM ET");
  // Before the bell on a session day: opens today.
  assert.equal(marketClock(Date.parse("2026-12-07T13:00:00Z")).detail, "Opens today 9:30 AM ET");
  // Saturday: opens Monday.
  assert.equal(marketClock(Date.parse("2026-12-05T16:00:00Z")).detail, "Opens Mon 9:30 AM ET");
  // Christmas Day 2026 is a Friday holiday: the next open is Monday the 28th.
  assert.equal(marketClock(Date.parse("2026-12-25T16:00:00Z")).detail, "Opens Mon 9:30 AM ET");
  // The day after Thanksgiving is a half day: closes 1:00 PM.
  assert.equal(marketClock(Date.parse("2026-11-27T16:00:00Z")).detail, "Closes 1:00 PM ET (half day)");
});

test("ago in short words", () => {
  const now = Date.parse("2026-12-07T15:00:00Z");
  assert.equal(agoShort(now - 10_000, now), "just now");
  assert.equal(agoShort(now - 4 * 60_000, now), "4 min ago");
  assert.equal(agoShort(now - 2 * 3600_000, now), "2 h ago");
  assert.equal(agoShort(now - 3 * 86400_000, now), "3 d ago");
  assert.equal(agoShort(null, now), "–");
});

test("a fund by its name: ETFs, ETNs and the index funds; a company is not one (stocks6)", async () => {
  const { looksLikeFund } = await import("./format.ts");
  assert.equal(looksLikeFund("SNXX", "Tradr 2X Long SNDK Daily ETF (leveraged)"), true);
  assert.equal(looksLikeFund("SPY", "S&P 500"), true);
  assert.equal(looksLikeFund("XNDU", "Xanadu Quantum Technologies Limited"), false);
  assert.equal(looksLikeFund("O", "Realty Income Corporation"), false);
});
