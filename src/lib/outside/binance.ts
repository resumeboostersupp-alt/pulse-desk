// Which crypto questions say in their rules that they settle on Binance's own price ("the Binance 1 minute candle for
// BTC/USDT"). The price itself is no longer read (src21, 2026-12-28): Binance refused this site, and
// data-api.binance.vision, the address it came from, is Binance too. outside/stopped.ts says so on those questions.
// Another exchange's price is never put in its place. Pure: no request is made here.
import type { OutsideQuestion } from "./types.ts";

const PAIR = /\b([A-Z0-9]{2,10})\s*\/\s*(USDT|USDC|FDUSD)\b/;

/** The Binance pair a question settles on, e.g. "BTCUSDT", or null when its rules do not name Binance and a pair. */
export function matchBinancePair(question: OutsideQuestion): { symbol: string; base: string; quote: string } | null {
  const rules = question.rules ?? "";
  if (!/\bbinance\b/i.test(rules)) return null;
  const m = PAIR.exec(rules.toUpperCase());
  if (!m) return null;
  return { symbol: `${m[1]}${m[2]}`, base: m[1], quote: m[2] };
}
