import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPerpRead, buildSwingRead, fmtPrice, levelNearPrice, matchPerpCoin, parseCandles, parseMetaAndCtxs, settleAtFor, swingRange } from "./perps.ts";
import type { OutsideQuestion } from "./types.ts";

// Trimmed from POST https://api.hyperliquid.xyz/info {"type":"metaAndAssetCtxs"} at 2026-12-02 (six of 235 coins, same order in both halves).
const META = [{ universe: [{ name: "BTC", szDecimals: 5, maxLeverage: 40 }, { name: "MATIC", szDecimals: 1, maxLeverage: 20, isDelisted: true }, { name: "SOL", szDecimals: 2, maxLeverage: 20 }, { name: "DOGE", szDecimals: 0, maxLeverage: 10 }, { name: "XRP", szDecimals: 0, maxLeverage: 20 }, { name: "HYPE", szDecimals: 2, maxLeverage: 10 }] }, [{ funding: "0.0000125", openInterest: "35516.49422", prevDayPx: "60630.0", dayNtlVlm: "3577138107.1406760216", oraclePx: "59847.0", markPx: "59832.0" }, { funding: "0.0", openInterest: "0.0", prevDayPx: "0.37621", dayNtlVlm: "0.0", oraclePx: "0.3754", markPx: "0.37621" }, { funding: "0.0000125", openInterest: "3899352.1799999997", prevDayPx: "73.224", dayNtlVlm: "102456864.0172199905", oraclePx: "72.465", markPx: "72.44" }, { funding: "0.0000035859", openInterest: "399238416.0", prevDayPx: "0.058989", dayNtlVlm: "7304446.6769049987", oraclePx: "0.059422", markPx: "0.05939" }, { funding: "0.0000006664", openInterest: "60422360.0", prevDayPx: "0.95122", dayNtlVlm: "20550026.6522600017", oraclePx: "0.940083", markPx: "0.93965" }, { funding: "0.0000125", openInterest: "18899134.8599999845", prevDayPx: "69.62", dayNtlVlm: "406125332.3931295276", oraclePx: "66.7631", markPx: "66.752" }]];

// Trimmed from {"type":"candleSnapshot","req":{"coin":"SOL","interval":"1d",...}} at 2026-12-02: open time, close time, close.
const CANDLES = [[1792713600000, "102.77"], [1792800000000, "102.34"], [1792886400000, "101.33"], [1792972800000, "100.93"], [1793059200000, "101.34"], [1793145600000, "102.39"], [1793232000000, "95.611"], [1793318400000, "96.274"], [1793404800000, "95.403"], [1793491200000, "94.494"], [1793577600000, "91.95"], [1793664000000, "92.824"], [1793750400000, "95.57"], [1793836800000, "89.291"], [1793923200000, "90.089"], [1794009600000, "89.779"], [1794096000000, "86.49"], [1794182400000, "86.685"], [1794268800000, "83.308"], [1794355200000, "83.237"], [1794441600000, "81.694"], [1794528000000, "78.123"], [1794614400000, "70.231"], [1794700800000, "72.731"], [1794787200000, "71.526"], [1794873600000, "75.16"], [1794960000000, "73.604"], [1795046400000, "73.113"], [1795132800000, "68.833"], [1795219200000, "70.273"], [1795305600000, "70.697"], [1795392000000, "71.996"], [1795478400000, "69.655"], [1795564800000, "70.472"], [1795651200000, "71.007"], [1795737600000, "71.642"], [1795824000000, "70.508"], [1795910400000, "71.354"], [1795996800000, "72.541"], [1796083200000, "72.446"], [1796169600000, "72.448"]].map(([t, c]) => ({ t, T: (t as number) + 86399999, s: "SOL", i: "1d", c }));

const NOW = Date.parse("2026-12-02T14:00:00Z");

const SOL_RULES = 'This market will resolve according to the final "Close" price of the Binance 1 minute candle for SOL/USDT closing at 12:00 in the ET timezone (noon) on the date specified in the title. Otherwise, this market will resolve to "No". The resolution source for this market is Binance, specifically the SOL/USDT "Close" prices currently available at https://www.binance.com/en/trade/SOL_USDT with "1m" and "Candles" selected on the top bar.';
const HYPE_RULES = 'This market will resolve to "Yes" if any Binance 1 minute candle for Hyperliquid (HYPE/USDT) between the creation of this market through 11:59 PM ET on the last day of the year specified in the title has a final "High" price equal to or greater than the price specified in the title.';

const q = (over: Partial<OutsideQuestion> = {}): OutsideQuestion => ({
  venue: "polymarket", title: "Solana price on December 4?", category: "Crypto", closesAt: "2026-12-04T17:00:00Z", rules: SOL_RULES,
  outcomes: [{ label: "70-80", price: 0.75 }, { label: "60-70", price: 0.22 }, { label: "80-90", price: 0.02 }],
  ...over,
});

test("market list: coins by name, delisted coins dropped, odd rows refused", () => {
  const m = parseMetaAndCtxs(META);
  assert.equal(m.size, 5);
  assert.equal(m.has("MATIC"), false);
  const sol = m.get("SOL")!;
  assert.equal(sol.mark, 72.44);
  assert.equal(sol.oracle, 72.465);
  assert.equal(sol.funding, 0.0000125);
  assert.equal(sol.prevDay, 73.224);
  assert.equal(parseMetaAndCtxs(null).size, 0);
  assert.equal(parseMetaAndCtxs("<html>").size, 0);
  // Halves of different lengths cannot be paired.
  assert.equal(parseMetaAndCtxs([META[0], (META[1] as unknown[]).slice(1)]).size, 0);
});

test("candles: oldest first, the running day left out", () => {
  const closes = parseCandles(CANDLES, NOW);
  assert.equal(closes.length, 40); // the Dec 2 candle closes at 23:59 UTC, after NOW
  assert.equal(closes[0].close, 102.77);
  assert.equal(closes[closes.length - 1].close, 72.446);
  assert.deepEqual(parseCandles({ error: "x" }, NOW), []);
});

test("matching: one named coin, a price question, crypto context", () => {
  assert.equal(matchPerpCoin(q())?.coin, "SOL");
  assert.equal(matchPerpCoin(q({ title: "XRP above ___ on December 4?: 0.90", rules: SOL_RULES.replace(/SOL/g, "XRP") }))?.coin, "XRP");
  assert.equal(matchPerpCoin(q({ title: "What price will Hyperliquid hit in 2026?", rules: HYPE_RULES }))?.coin, "HYPE");
  assert.equal(matchPerpCoin(q({ title: "Dogecoin Up or Down on December 2?" }))?.coin, "DOGE");
  // Titles that must not match.
  assert.equal(matchPerpCoin(q({ title: "Bitcoin above ___ on December 4?" })), null, "Bitcoin is Deribit's");
  assert.equal(matchPerpCoin(q({ title: "Solana ETF approved by December 31?" })), null, "not a price");
  assert.equal(matchPerpCoin(q({ title: "Will Solana flip Ethereum by market cap in 2026?" })), null, "market cap");
  assert.equal(matchPerpCoin(q({ title: "Hyperliquid FDV above ___ one day after launch?" })), null, "FDV");
  assert.equal(matchPerpCoin(q({ title: "Colorado Avalanche vs. Dallas Stars", category: "Sports", rules: "NHL game" })), null, "hockey");
  assert.equal(matchPerpCoin(q({ title: "Solana vs XRP: which is higher on December 31?" })), null, "two coins");
  assert.equal(matchPerpCoin(q({ title: "Solana price on December 4?", category: "Sports", rules: "Something about a band called Solana." })), null, "no crypto context");
  assert.equal(matchPerpCoin(q({ title: "Hyperliquid daily volume above $10B on December 4?" })), null, "volume");
  // Review 2026-12-02: a company, an ordinary word or a name that shares a coin's ticker.
  assert.equal(matchPerpCoin(q({ title: "Will Ripple close its acquisition of GTreasury by December 31?", rules: "Ripple, the crypto company" })), null, "Ripple the company");
  assert.equal(matchPerpCoin(q({ title: "Will the hype train end? Crypto Twitter", rules: "coin" })), null, "hype the word");
  assert.equal(matchPerpCoin(q({ title: "Will Ada Lovelace movie trade at box office", category: "Movies", rules: "coin" })), null, "Ada the name");
  assert.equal(matchPerpCoin(q({ title: "Will DOGE savings reach $200B by December 31?", category: "Politics and world", rules: "Department of Government Efficiency; Elon Musk's meme coin aside" })), null, "DOGE the office");
  assert.equal(matchPerpCoin(q({ title: "Will Hyperliquid reach #1 among perp DEXs by December 31?" })), null, "a ranking");
  assert.equal(matchPerpCoin(q({ title: "Will HYPE be above $60 on December 5?", rules: "HYPE/USDT on Binance" }))?.coin, "HYPE", "ticker with its pair in the rules");
});

test("settling moment: only for price-at-a-moment questions", () => {
  assert.equal(settleAtFor(q()), Date.parse("2026-12-04T17:00:00Z"));
  assert.equal(settleAtFor(q({ title: "What price will Hyperliquid hit in 2026?", rules: HYPE_RULES })), null);
  assert.equal(settleAtFor(q({ title: "Solana above $80 on December 4?", rules: 'any 1 minute candle has a final "High" price' })), null);
  assert.equal(settleAtFor(q({ title: "Solana Up or Down - December 3, 9:00AM-10:00AM ET" })), null, "a move within a later window");
});

test("price read: funding, open bets and the day's change in plain words, no chance", () => {
  const sol = parseMetaAndCtxs(META).get("SOL")!;
  const r = buildPerpRead("Solana", sol, NOW)!;
  assert.equal(r.id, "hyperliquid-perp-sol");
  assert.equal(r.chance, undefined);
  assert.equal(r.chanceFor, undefined);
  assert.match(r.value, /^\$72\.44 \(−1\.1% over 24 hours\); funding \+0\.0013% an hour \(about \+11% a year\); open bets \$282\.\d million$/);
  assert.match(r.detail, /resting rate/);
  assert.equal(r.url, "https://app.hyperliquid.xyz/trade/SOL");
  const xrp = buildPerpRead("XRP", parseMetaAndCtxs(META).get("XRP")!, NOW)!;
  assert.match(xrp.detail, /below Hyperliquid's resting rate/);
  // A futures price far from the spot index is a broken row.
  assert.equal(buildPerpRead("Solana", { ...sol, mark: 80 }, NOW), null);
});

test("swing read: a range from past swings, labelled as context, never a chance", () => {
  const closes = parseCandles(CANDLES, NOW);
  const at = Date.parse("2026-12-04T17:00:00Z");
  const r = buildSwingRead("Solana", "SOL", closes, 72.44, at, NOW)!;
  assert.equal(r.id, "hyperliquid-swing-sol");
  assert.equal(r.chance, undefined);
  assert.match(r.label, /plain bell curve, context only/);
  assert.match(r.value, /^about ±\d+\.\d%, roughly \$\d\d\.\d\d to \$\d\d\.\d\d$/);
  assert.match(r.detail, /not a chance for any outcome/);
  // A touch question gets the daily figure only.
  const t = buildSwingRead("Solana", "SOL", closes, 72.44, null, NOW)!;
  assert.match(t.value, /a day$/);
  // Stale candles say nothing.
  assert.equal(buildSwingRead("Solana", "SOL", closes, 72.44, at, NOW + 10 * 86400000), null);
});

test("arithmetic: the range is ±swing·√days in log price; prices keep their size", () => {
  const r = swingRange(100, 0.04, 4)!;
  assert.ok(Math.abs(r.pct - 0.08) < 1e-12);
  assert.ok(Math.abs(r.lo - 100 * Math.exp(-0.08)) < 1e-9);
  assert.ok(Math.abs(r.hi - 100 * Math.exp(0.08)) < 1e-9);
  assert.equal(swingRange(100, 0, 4), null);
  assert.equal(fmtPrice(72.44), "$72.44");
  assert.equal(fmtPrice(0.93965), "$0.9397");
  assert.equal(fmtPrice(0.05939), "$0.05939");
  assert.equal(fmtPrice(806.0232), "$806.02");
});

test("a level far from the price means a wrong match", () => {
  assert.equal(levelNearPrice(q(), 72.44), true);
  assert.equal(levelNearPrice(q({ outcomes: [{ label: "↑ 2,000", price: 0.01 }] }), 72.44), false);
});
