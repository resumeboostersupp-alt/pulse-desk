import "../../../scripts/no-real-fetch.mjs"; // audit16: no request leaves the machine (scripts/fetch-guard.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  black76Call, black76D, buildOptionsRead, callSpreadChance, chanceAboveAt, chanceFromCurve, expiryChanceAbove, interpolateVariance, ivAt, normCdf,
  parseChain, parseInstrument, pickExpiries, settleTime, settlingSource, shapeQuestion, statedTimes, type Chain, type Strike,
} from "./deribit-options.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option at
// 2026-12-02T01:41:52Z: [instrument_name, mark_price (BTC), mark_iv, underlying_price, bid_price, ask_price].
const ROWS: Array<[string, number, number, number, number, number]> = [
  ["BTC-4DEC26-56000-C", 0.0645536, 63.65, 59719.26, 0.0625, 0.0665],
  ["BTC-4DEC26-56000-P", 0.00229133, 63.65, 59719.26, 0.0021, 0.0024],
  ["BTC-4DEC26-57000-C", 0.04909858, 58.03, 59719.26, 0.047, 0.051],
  ["BTC-4DEC26-57000-P", 0.00358163, 58.03, 59719.01, 0.0034, 0.0037],
  ["BTC-4DEC26-57500-C", 0.0417353, 55.56, 59719.01, 0.04, 0.0435],
  ["BTC-4DEC26-58000-C", 0.03473203, 53.34, 59719.01, 0.033, 0.036],
  ["BTC-4DEC26-58000-P", 0.0059604, 53.34, 59719.26, 0.0055, 0.0065],
  ["BTC-4DEC26-58500-C", 0.02812265, 51.09, 59719.01, 0.027, 0.029],
  ["BTC-4DEC26-59000-C", 0.02215087, 49.32, 59719.01, 0.0215, 0.023],
  ["BTC-4DEC26-59000-P", 0.01012455, 49.32, 59719.01, 0.0095, 0.0105],
  ["BTC-4DEC26-59500-C", 0.01695626, 48.03, 59719.26, 0.0165, 0.0175],
  ["BTC-4DEC26-60000-C", 0.01254143, 46.95, 59719.26, 0.012, 0.013],
  ["BTC-4DEC26-60000-P", 0.01726043, 46.95, 59719.01, 0.0165, 0.0175],
  ["BTC-4DEC26-60500-C", 0.00895523, 46.11, 59719.26, 0.0085, 0.0095],
  ["BTC-4DEC26-61000-C", 0.00625241, 45.78, 59719.26, 0.006, 0.0065],
  ["BTC-4DEC26-61000-P", 0.02771672, 45.78, 59719.26, 0.0265, 0.0285],
  ["BTC-4DEC26-61500-C", 0.00431049, 45.93, 59719.01, 0.0041, 0.0045],
  ["BTC-4DEC26-62000-C", 0.00296248, 46.48, 59719.26, 0.0028, 0.0032],
  ["BTC-4DEC26-62000-P", 0.04117211, 46.48, 59719.26, 0.039, 0.043],
  ["BTC-4DEC26-63000-C", 0.00153024, 49.28, 59719.01, 0.0015, 0.0016],
  ["BTC-4DEC26-63000-P", 0.05648518, 49.28, 59719.26, 0.054, 0.0585],
  ["BTC-4DEC26-64000-C", 0.00078555, 51.93, 59719.01, 0.0007, 0.0009],
  ["BTC-4DEC26-64000-P", 0.07248581, 51.93, 59719.26, 0.07, 0.0745],
  ["BTC-5DEC26-56000-C", 0.06571326, 59.77, 59722.44, 0.064, 0.068],
  ["BTC-5DEC26-56000-P", 0.00348852, 59.77, 59722.69, 0.0033, 0.0037],
  ["BTC-5DEC26-57000-C", 0.05079865, 55.7, 59722.69, 0.049, 0.053],
  ["BTC-5DEC26-57000-P", 0.0053199, 55.7, 59722.69, 0.005, 0.0055],
  ["BTC-5DEC26-58000-C", 0.03703968, 52.14, 59722.44, 0.0365, 0.038],
  ["BTC-5DEC26-58000-P", 0.00830691, 52.14, 59722.69, 0.008, 0.0085],
  ["BTC-5DEC26-58500-C", 0.03079161, 50.61, 59722.69, 0.03, 0.032],
  ["BTC-5DEC26-59000-C", 0.02509482, 49.31, 59722.44, 0.0245, 0.026],
  ["BTC-5DEC26-59000-P", 0.01310805, 49.31, 59722.44, 0.0125, 0.0135],
  ["BTC-5DEC26-59500-C", 0.02007455, 48.37, 59722.69, 0.0195, 0.0205],
  ["BTC-5DEC26-60000-C", 0.01575415, 47.7, 59722.69, 0.015, 0.016],
  ["BTC-5DEC26-60000-P", 0.02051336, 47.7, 59722.69, 0.02, 0.021],
  ["BTC-5DEC26-60500-C", 0.01201383, 46.93, 59722.69, 0.0115, 0.0125],
  ["BTC-5DEC26-61000-C", 0.00905153, 46.63, 59722.69, 0.0085, 0.0095],
  ["BTC-5DEC26-61000-P", 0.03055672, 46.63, 59722.69, 0.0295, 0.0315],
  ["BTC-5DEC26-61500-C", 0.00680827, 46.83, 59722.69, 0.0065, 0.007],
  ["BTC-5DEC26-62000-C", 0.00508034, 47.2, 59722.69, 0.0048, 0.0055],
  ["BTC-5DEC26-62000-P", 0.04333152, 47.2, 59722.69, 0.041, 0.045],
  ["BTC-5DEC26-62500-C", 0.00366126, 47.24, 59722.69, 0.0034, 0.0039],
  ["BTC-5DEC26-63000-C", 0.00267558, 47.74, 59722.69, 0.0025, 0.0029],
  ["BTC-5DEC26-63000-P", 0.05767275, 47.74, 59722.69, 0.0555, 0.06],
  ["BTC-5DEC26-63500-C", 0.00196231, 48.42, 59722.69, 0.0018, 0.0021],
  ["BTC-5DEC26-64000-C", 0.00146192, 49.33, 59722.69, 0.0013, 0.0016],
  ["BTC-5DEC26-64000-P", 0.07320507, 49.33, 59722.69, 0.071, 0.075],
];
const AS_OF = 1796175712389; // 2026-12-02T01:41:52Z
const book = (rows = ROWS, at = AS_OF) => ({
  jsonrpc: "2.0",
  result: rows.map(([instrument_name, mark_price, mark_iv, underlying_price, bid_price, ask_price]) => ({
    instrument_name, mark_price, mark_iv, underlying_price, bid_price, ask_price, creation_timestamp: at, estimated_delivery_price: 59710.84, interest_rate: 0, base_currency: "BTC",
  })),
});
const CHAIN = parseChain(book(), "BTC") as Chain;
const NOW = AS_OF + 60000;

const ABOVE_RULES =
  'This market will resolve to "Yes" if the Binance 1 minute candle for BTC/USDT closing at 12:00 in the ET timezone (noon) on the date specified in the title has a final "Close" price higher than the price specified in the title. Otherwise, this market will resolve to "No".';
const HIT_RULES =
  'This market will immediately resolve to "Yes" if any Binance 1 minute candle for BTC/USDT during the month specified in the title (from 00:00 AM ET on the first day to 11:59 PM ET on the last), has a final High price equal to or greater than the price specified in the title.';

const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({
  venue: "polymarket",
  title: "Bitcoin above ___ on December 4?: 60,000",
  category: "Crypto",
  closesAt: "2026-12-04T17:00:00Z",
  rules: ABOVE_RULES,
  outcomes: [{ label: "60,000", price: 0.42 }],
  ...over,
});

test("normal curve and Black-76 pieces", () => {
  assert.ok(Math.abs(normCdf(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(normCdf(1.959964) - 0.975) < 1e-6);
  assert.ok(Math.abs(normCdf(-1) - 0.158655) < 1e-6);
  const d = black76D(100, 100, 0.2, 1)!;
  assert.ok(Math.abs(d.d1 - 0.1) < 1e-12 && Math.abs(d.d2 + 0.1) < 1e-12);
  assert.equal(black76D(100, 0, 0.2, 1), null);
  assert.equal(black76D(100, 100, 0.2, 0), null);
  // At the money, C = F·(N(σ√T/2) − N(−σ√T/2)) ~ 0.4·F·σ√T.
  assert.ok(Math.abs(black76Call(100, 100, 0.2, 1)! - 7.9656) < 1e-3);
  // Matches Deribit's own mark to within 0.3% ($3): BTC-5DEC26-60000-C at 47.7% and F = 59,722.69, 3.26 days
  // out, is 0.01575 BTC (mark price in coin = Black-76 dollar price / forward).
  const T = (Date.UTC(2026, 11, 5, 8) - AS_OF) / (365 * 86400000);
  assert.ok(Math.abs(black76Call(59722.69, 60000, 0.477, T)! / 59722.69 - 0.01575415) < 0.0001);
});

test("a call spread recovers a known lognormal chance from synthetic prices", () => {
  const F = 60000;
  const sigma = 0.5;
  const T = 7 / 365;
  const strikes: Strike[] = [];
  for (let k = 50000; k <= 70000; k += 500) strikes.push({ strike: k, call: black76Call(F, k, sigma, T)!, iv: sigma, quoted: true });
  for (const K of [56000, 60000, 61200, 64750]) {
    // The lognormal answer, worked out directly: P(S > K) = 1 − N((ln(K/F) + σ²T/2) / σ√T).
    const truth = 1 - normCdf((Math.log(K / F) + 0.5 * sigma * sigma * T) / (sigma * Math.sqrt(T)));
    const spread = callSpreadChance(strikes, K, 2000)!;
    assert.ok(Math.abs(spread.chance - truth) < 0.002, `${K}: ${spread.chance} vs ${truth}`);
    assert.ok(Math.abs(chanceFromCurve(F, K, sigma, T, 0)! - truth) < 1e-9);
  }
  // Outside the listed strikes, or with spreads wider than allowed, there is no answer.
  assert.equal(callSpreadChance(strikes, 70100, 2000), null);
  assert.equal(callSpreadChance(strikes, 49000, 2000), null);
  assert.equal(callSpreadChance(strikes, 60000, 400), null);
  // A strike with no quotes on either side is a missing strike.
  const gap = strikes.map((s) => (s.strike === 60000 ? { ...s, quoted: false } : s));
  assert.equal(callSpreadChance(gap, 60100, 2000), null);
});

test("with a volatility skew, the curve's chance needs its slope term to match the call spread", () => {
  const F = 60000;
  const T = 5 / 365;
  const iv = (k: number) => 0.5 - 0.00002 * (k - 60000); // dearer low strikes, as in crypto
  const strikes: Strike[] = [];
  for (let k = 52000; k <= 68000; k += 500) strikes.push({ strike: k, call: black76Call(F, k, iv(k), T)!, iv: iv(k), quoted: true });
  const K = 61000;
  const spread = callSpreadChance(strikes, K, 2000)!.chance;
  const vol = ivAt(strikes, K)!;
  assert.ok(Math.abs(vol.iv - iv(K)) < 1e-9 && Math.abs(vol.slope + 0.00002) < 1e-12);
  const withSlope = chanceFromCurve(F, K, vol.iv, T, vol.slope)!;
  const plain = chanceFromCurve(F, K, vol.iv, T, 0)!;
  assert.ok(Math.abs(spread - withSlope) < 0.003, `${spread} vs ${withSlope}`);
  assert.ok(Math.abs(spread - plain) > 0.03, `plain N(d2) ${plain} should differ from ${spread}`);
});

test("total variance interpolates linearly in time", () => {
  assert.equal(interpolateVariance(1, 0.01, 3, 0.03, 2), 0.02);
  assert.equal(interpolateVariance(0, 0, 2, 0.04, 0.5), 0.01);
  assert.equal(interpolateVariance(1, 0.01, 3, 0.03, 4), null);
  assert.equal(interpolateVariance(3, 0.01, 1, 0.03, 2), null);
});

test("instrument names and the chain parse", () => {
  assert.deepEqual(parseInstrument("BTC-5DEC26-60000-C", "BTC"), { expiry: Date.UTC(2026, 11, 5, 8), strike: 60000, right: "C" });
  assert.deepEqual(parseInstrument("ETH-26MAR27-2000-P", "ETH"), { expiry: Date.UTC(2027, 2, 26, 8), strike: 2000, right: "P" });
  assert.equal(parseInstrument("ETH-26MAR27-2000-P", "BTC"), null);
  assert.equal(parseInstrument("BTC-31NOV26-60000-C", "BTC"), null);
  assert.equal(parseInstrument("BTC_USDC-5DEC26-60000-C", "BTC"), null);
  assert.equal(parseInstrument("BTC-PERPETUAL", "BTC"), null);
  assert.equal(CHAIN.expiries.length, 2);
  assert.equal(CHAIN.asOf, AS_OF);
  assert.equal(CHAIN.expiries[1].forward, 59722.69);
  const s60 = CHAIN.expiries[1].strikes.find((s) => s.strike === 60000)!;
  assert.ok(Math.abs(s60.call - 0.01575415 * 59722.69) < 1e-6);
  // A strike listed only as a put gets its call by put-call parity.
  const putOnly = parseChain(book([["BTC-5DEC26-59000-P", 0.01310805, 49.31, 59722.44, 0.0125, 0.0135], ["BTC-5DEC26-60000-C", 0.01575415, 47.7, 59722.69, 0.015, 0.016], ["BTC-5DEC26-61000-C", 0.00905153, 46.63, 59722.69, 0.0085, 0.0095]]), "BTC")!;
  const s59 = putOnly.expiries[0].strikes[0];
  assert.ok(Math.abs(s59.call - (0.01310805 * 59722.44 + 59722.69 - 59000)) < 1e-6);
  assert.equal(parseChain({ error: { code: 10028, message: "too_many_requests" } }, "BTC"), null);
  assert.equal(parseChain("<html>", "BTC"), null);
  assert.equal(parseChain({ result: [] }, "BTC"), null);
});

test("on the real chain, call spreads and the curve agree at each expiry", () => {
  for (const e of CHAIN.expiries) {
    for (const K of [58000, 60000, 61200, 63000]) {
      const x = expiryChanceAbove(e, K, NOW);
      assert.ok(x, `${new Date(e.expiry).toISOString()} ${K}`);
      assert.ok(Math.abs(x.spread - x.curve) < 0.03);
    }
  }
  // Beyond the listed strikes there is no answer.
  assert.equal(expiryChanceAbove(CHAIN.expiries[1], 66000, NOW), null);
  assert.equal(expiryChanceAbove(CHAIN.expiries[1], 55000, NOW), null);
});

test("the real chain gives a chance for 'Bitcoin above 60,000 at noon on December 4', between its two expiries", () => {
  const read = buildOptionsRead(q({}), CHAIN, NOW)!;
  assert.equal(read.id, "deribit-options-btc");
  assert.equal(read.chanceFor, "60,000");
  const d4 = expiryChanceAbove(CHAIN.expiries[0], 60000, NOW)!.spread;
  const d5 = expiryChanceAbove(CHAIN.expiries[1], 60000, NOW)!.spread;
  // Noon New York is nine hours after the Dec 4 expiry: the chance lies between the two expiries' figures.
  assert.ok(read.chance! >= Math.min(d4, d5) - 0.005 && read.chance! <= Math.max(d4, d5) + 0.005, `${read.chance} vs ${d4}, ${d5}`);
  // Same moment, Polymarket's "Bitcoin above 60,000 on December 5" traded at 46.5.
  assert.ok(read.chance! > 0.42 && read.chance! < 0.5, String(read.chance));
  // At an expiry's own time the blend is exactly that expiry's call-spread chance.
  const bracketAt = pickExpiries(CHAIN, CHAIN.expiries[1].expiry, NOW)!;
  assert.ok(Math.abs(chanceAboveAt(bracketAt, 60000, CHAIN.expiries[1].expiry, NOW)!.chance - d5) < 1e-9);
  assert.match(read.detail, /at the Dec 4 08:00 UTC expiry and .* at the Dec 5 08:00 UTC expiry/);
  assert.match(read.method!, /total variance/);
  assert.match(read.method!, /Dec 4 08:00 UTC and Dec 5 08:00 UTC/);
  assert.match(read.detail, /Binance's BTC\/USDT price/);
  assert.equal(read.url, "https://www.deribit.com/options/BTC");
  // A range and a "below" level from the same chain.
  const range = buildOptionsRead(q({ title: "Bitcoin price on December 4?", outcomes: [{ label: "58,000-60,000", price: 0.3 }, { label: "60,000-62,000", price: 0.28 }] }), CHAIN, NOW)!;
  assert.equal(range.chanceFor, "58,000-60,000");
  assert.ok(range.chance! > 0.2 && range.chance! < 0.4, String(range.chance));
  const below = buildOptionsRead(q({ title: "Bitcoin price on December 4?", outcomes: [{ label: "<58,000", price: 0.2 }, { label: "58,000-60,000", price: 0.3 }] }), CHAIN, NOW)!;
  assert.ok(below.chance! > 0.1 && below.chance! < 0.3, String(below.chance));
});

test("titles that must not match", () => {
  for (const [title, rules] of [
    ["What price will Bitcoin hit on December 4?: ↑ 62,000", HIT_RULES],
    ["What price will Bitcoin hit in December?: ↓ 55,000", HIT_RULES],
    ["Bitcoin Up or Down on December 4?", ABOVE_RULES],
    ["Will MicroStrategy buy Bitcoin on December 4?", ""],
    ["Bitcoin above $70,000 by December 31?", ""],
    ["Bitcoin ETF inflows above $1B on December 4?", ""],
    ["Bitcoin Cash above ___ on December 4?: 500", ""],
    ["Bitcoin price today at 5pm EST?", ""],
    ["Will Solana be above $200 on December 4?", ""],
    ["Bitcoin above ___ on December 4?: 60,000", HIT_RULES],
    // Reviewer 2026-12-02: a price in euros, the day's highest price, and an average over several days.
    ["Bitcoin above 60,000 in EUR on December 4?", ABOVE_RULES],
    ["Bitcoin above ___ on December 4?: 60,000", "Resolves Yes if the highest BTC price on Coinbase on December 4 is above the price in the title."],
    ["Bitcoin above ___ on December 4?: 60,000", "Resolves Yes if the average BTC price from December 1 to December 4 is higher than the price in the title."],
  ]) {
    const outcomes = /hit|___/.test(title) ? [{ label: title.split(": ")[1], price: 0.3 }] : [{ label: "Yes", price: 0.4 }];
    assert.equal(shapeQuestion(q({ title, rules, outcomes })), null, title);
  }
  // Kalshi's settling average over the sixty seconds before the time is still the price at one moment.
  assert.ok(shapeQuestion(q({ venue: "kalshi", title: "Bitcoin price on Dec 4, 2026 at 12pm EST?", rules: "the simple average of the sixty seconds of the CF Benchmarks Bitcoin Real-Time Index (BRTI) before 12 PM ET", outcomes: [{ label: "$59,500 to $59,999.99", price: 0.1 }] })));
});

test("the fallback from a failed earlier expiry needs a later expiry within three days", () => {
  // A Dec 2 noon question. The expiry before it (the Dec 4 chain, re-dated to Dec 2 08:00 and given a bad mark)
  // fails its checks; the expiry after it is the Dec 5 chain.
  const bad = ROWS.map((r) => (r[0] === "BTC-4DEC26-60000-C" ? ([r[0], 0.0172, r[2], r[3], r[4], r[5]] as typeof r) : r));
  const chain = parseChain(book(bad), "BTC")!;
  const question = q({ title: "Bitcoin above ___ on December 2?: 60,000", closesAt: "2026-12-02T17:00:00Z" });
  const withAfter = (expiry: number): Chain => ({ ...chain, expiries: [{ ...chain.expiries[0], expiry: Date.UTC(2026, 11, 2, 8) }, { ...chain.expiries[1], expiry }] });
  // Dec 5 08:00 is 2.6 days after the question: the blend from now is allowed.
  assert.ok(buildOptionsRead(question, withAfter(Date.UTC(2026, 11, 5, 8)), NOW)?.chance);
  // Dec 9 08:00 is 6.6 days after: its volatility is not this question's, so no read.
  assert.equal(buildOptionsRead(question, withAfter(Date.UTC(2026, 11, 9, 8)), NOW), null);
});

test("the settling time must be the stated date and clock time", () => {
  assert.equal(settleTime(q({})), Date.parse("2026-12-04T17:00:00Z"));
  // The rules say noon New York; a close at 5pm New York is a different moment.
  assert.equal(settleTime(q({ closesAt: "2026-12-04T22:00:00Z" })), null);
  // The title's date is not the close's date.
  assert.equal(settleTime(q({ closesAt: "2026-12-05T17:00:00Z" })), null);
  // Two dates in the title: unclear.
  assert.equal(settleTime(q({ title: "Bitcoin above 60,000 on December 4 or December 5?" })), null);
  // A Kalshi title with its own clock time.
  assert.equal(settleTime(q({ venue: "kalshi", title: "Bitcoin price on Dec 4, 2026 at 5pm EST?", rules: "", closesAt: "2026-12-04T22:00:00Z" })), Date.parse("2026-12-04T22:00:00Z"));
  assert.equal(settleTime(q({ title: "Bitcoin above ___ on December 1, 9PM ET?: 59,600", rules: "", closesAt: "2026-12-02T02:00:00Z" })), Date.parse("2026-12-02T02:00:00Z"));
  assert.deepEqual(statedTimes("closing at 12:00 in the ET timezone (noon)"), [{ zone: "ET", h: 12, mi: 0 }, { zone: "ET", h: 12, mi: 0 }]);
  assert.deepEqual(statedTimes("at 9PM ET"), [{ zone: "ET", h: 21, mi: 0 }]);
  assert.deepEqual(statedTimes("settles 5 ET"), []);
  assert.equal(settlingSource(ABOVE_RULES, "BTC"), "Binance's BTC/USDT price");
  assert.equal(settlingSource("the CF Benchmarks Bitcoin Real-Time Index (BRTI)", "BTC"), "CF Benchmarks' real-time index");
});

test("within 12 hours of the close: context only, no chance", () => {
  // Live 2026-12-02 01:42 UTC: "Bitcoin above ___ on December 1, 9PM ET?" settles 18 minutes later on Binance.
  const soon = q({ title: "Bitcoin above ___ on December 1, 9PM ET?: 60,000", rules: ABOVE_RULES.replace("12:00 in the ET timezone (noon) on the date specified in the title", "9:00 PM ET on the date and time specified in the title"), closesAt: "2026-12-02T02:00:00Z" });
  const read = buildOptionsRead(soon, CHAIN, NOW)!;
  assert.equal(read.chance, undefined);
  assert.equal(read.chanceFor, undefined);
  assert.match(read.label, /context only/);
  assert.match(read.detail, /under 12 hours/);
  // The fixture's nearest expiry is December 4.
  assert.match(read.value, /Dec 4 08:00 UTC expiry/);
});

test("no chance when the chain is stale, the level is off the strikes, the expiries are far, or the two methods disagree", () => {
  assert.equal(buildOptionsRead(q({}), CHAIN, AS_OF + 20 * 60000), null);
  assert.equal(buildOptionsRead(q({ title: "Bitcoin above ___ on December 4?: 68,000", outcomes: [{ label: "68,000", price: 0.01 }] }), CHAIN, NOW), null);
  // A question on December 9 has no expiry after it in this chain.
  assert.equal(buildOptionsRead(q({ title: "Bitcoin above ___ on December 9?: 60,000", closesAt: "2026-12-09T17:00:00Z" }), CHAIN, NOW), null);
  // Expiries ten days either side of a question thirteen days out are too far from it.
  const far: Chain = { ...CHAIN, expiries: [{ ...CHAIN.expiries[0], expiry: Date.UTC(2026, 11, 5, 8) }, { ...CHAIN.expiries[1], expiry: Date.UTC(2026, 11, 25, 8) }] };
  assert.equal(pickExpiries(far, Date.parse("2026-12-15T17:00:00Z"), NOW), null);
  assert.ok(pickExpiries(far, Date.parse("2026-12-06T17:00:00Z"), NOW));
  // A bad mark at one strike makes the call-spread slope and the curve disagree: no chance.
  const bad = ROWS.map((r) => (r[0] === "BTC-5DEC26-60000-C" ? ([r[0], 0.0172, r[2], r[3], r[4], r[5]] as typeof r) : r));
  assert.equal(buildOptionsRead(q({}), parseChain(book(bad), "BTC")!, NOW), null);
  // An Ethereum question is not answered from the Bitcoin chain.
  assert.equal(buildOptionsRead(q({ title: "Ethereum above ___ on December 4?: 1,700", outcomes: [{ label: "1,700", price: 0.4 }] }), CHAIN, NOW), null);
});
