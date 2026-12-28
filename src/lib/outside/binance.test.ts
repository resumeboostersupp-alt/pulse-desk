import { test } from "node:test";
import assert from "node:assert/strict";
import { matchBinancePair } from "./binance.ts";
import type { OutsideQuestion } from "./types.ts";

const q = (over: Partial<OutsideQuestion>): OutsideQuestion => ({ venue: "polymarket", title: "Bitcoin above 60,000 on December 5?", category: "crypto", closesAt: null, rules: "", outcomes: [{ label: "Yes", price: 0.4 }], ...over });
const RULES = 'This market will resolve to "Yes" if the Binance 1 minute candle for BTC/USDT closing at 12:00 in the ET timezone (noon) on the date specified in the title has a final "Close" price above 60,000.';

test("matchBinancePair: needs Binance and a pair in the rules", () => {
  assert.deepEqual(matchBinancePair(q({ rules: RULES })), { symbol: "BTCUSDT", base: "BTC", quote: "USDT" });
  assert.equal(matchBinancePair(q({ rules: "Hyperliquid (HYPE/USDT) on Binance" }))?.symbol, "HYPEUSDT");
  assert.equal(matchBinancePair(q({ rules: "Resolves on Coinbase's BTC/USD price." })), null);
  assert.equal(matchBinancePair(q({ rules: "Resolves on Binance." })), null, "no pair named");
});
