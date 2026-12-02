// Binance's own price for a crypto question that settles on Binance. Many crypto questions say in their rules
// that they resolve on "the Binance 1 minute candle for BTC/USDT"; the site's other crypto readers use Deribit,
// Coinbase and OKX, which trade a few dollars away. This reader shows the settling exchange's own last finished
// one-minute close and its 24-hour range. Context only: it gives no chance and changes no forecast.
// Host: data-api.binance.vision, Binance's public market-data address. No key. Two requests a question, kept a
// minute; a 403, 418, 429 or 451 (or a web page) stops every request here for a day and nothing else is tried.
import type { OutsideQuestion, OutsideRead, OutsideReader } from "./types.ts";

export const BINANCE_HOST = "data-api.binance.vision";
const PAIR = /\b([A-Z0-9]{2,10})\s*\/\s*(USDT|USDC|FDUSD)\b/;
const DAY = 86400_000;
let pausedAt: number | null = null;
const kept = new Map<string, { at: number; reads: OutsideRead[] }>();

/** The Binance pair a question settles on, e.g. "BTCUSDT", or null when its rules do not name Binance and a pair. */
export function matchBinancePair(question: OutsideQuestion): { symbol: string; base: string; quote: string } | null {
  const rules = question.rules ?? "";
  if (!/\bbinance\b/i.test(rules)) return null;
  const m = PAIR.exec(rules.toUpperCase());
  if (!m) return null;
  return { symbol: `${m[1]}${m[2]}`, base: m[1], quote: m[2] };
}

export type Minute = { closeTime: number; close: number };
/** The newest FINISHED one-minute candle in a klines answer. */
export function parseLastMinute(json: unknown, now: number): Minute | null {
  if (!Array.isArray(json)) return null;
  const done = json
    .map((k) => (Array.isArray(k) ? { closeTime: Number(k[6]), close: Number(k[4]) } : null))
    .filter((k): k is Minute => !!k && Number.isFinite(k.closeTime) && Number.isFinite(k.close) && k.close > 0 && k.closeTime < now);
  return done.length ? done[done.length - 1] : null;
}

export type DayStats = { high: number; low: number; change: number };
export function parseDay(json: unknown): DayStats | null {
  const o = json as Record<string, unknown> | null;
  const high = Number(o?.highPrice), low = Number(o?.lowPrice), change = Number(o?.priceChangePercent);
  return high > 0 && low > 0 && high >= low && Number.isFinite(change) ? { high, low, change: change / 100 } : null;
}

const price = (x: number) => (x >= 1000 ? x.toLocaleString("en-US", { maximumFractionDigits: 2 }) : x >= 1 ? x.toFixed(x >= 100 ? 2 : 3) : x.toPrecision(4));

export function buildBinanceRead(pair: { symbol: string; base: string; quote: string }, minute: Minute, day: DayStats | null): OutsideRead {
  const at = new Date(minute.closeTime).toISOString();
  const range = day ? ` Over the last 24 hours it traded between ${price(day.low)} and ${price(day.high)} and is ${day.change >= 0 ? "up" : "down"} ${Math.abs(day.change * 100).toFixed(1)}%.` : "";
  return {
    id: "binance-settling-price",
    source: "Binance (the exchange this question settles on)",
    url: `https://www.binance.com/en/trade/${pair.base}_${pair.quote}`,
    label: `Binance's ${pair.base}/${pair.quote} price, last finished minute`,
    value: `${price(minute.close)} ${pair.quote}`,
    detail: `The rules settle this question on Binance's own ${pair.base}/${pair.quote} one-minute candle, so this is the price that counts; other exchanges can differ by a few dollars.${range} It says where the price is now, not where it will be when the question settles.`,
    asOf: at,
  };
}

type Got = { json: unknown } | "refused" | null;
async function get(url: string, fetchImpl: typeof fetch): Promise<Got> {
  try {
    const res = await fetchImpl(url, { headers: { Accept: "application/json", "User-Agent": "PulseDesk/1.0 (personal research)" }, signal: AbortSignal.timeout(6000) });
    const type = res.headers.get("content-type") ?? "";
    if ([403, 418, 429, 451].includes(res.status) || /text\/html/i.test(type)) return "refused";
    if (res.status !== 200) return null;
    return { json: await res.json() };
  } catch {
    return null;
  }
}

/** For tests: the reader with a given fetch. */
export function makeBinanceReader(fetchImpl: typeof fetch): OutsideReader {
  return async (question, now) => {
    try {
      const pair = matchBinancePair(question);
      if (!pair) return [];
      if (question.closesAt && Date.parse(question.closesAt) < now) return [];
      if (pausedAt != null && now - pausedAt < DAY) return [];
      const hit = kept.get(pair.symbol);
      if (hit && now - hit.at < 60_000) return hit.reads;
      const base = `https://${BINANCE_HOST}/api/v3`;
      const candles = await get(`${base}/klines?symbol=${pair.symbol}&interval=1m&limit=3`, fetchImpl);
      if (candles === "refused") { pausedAt = now; return []; }
      if (!candles) return [];
      const minute = parseLastMinute(candles.json, now);
      if (!minute || now - minute.closeTime > 10 * 60_000) return [];
      const dayGot = await get(`${base}/ticker/24hr?symbol=${pair.symbol}`, fetchImpl);
      if (dayGot === "refused") pausedAt = now;
      const reads = [buildBinanceRead(pair, minute, dayGot && dayGot !== "refused" ? parseDay(dayGot.json) : null)];
      kept.set(pair.symbol, { at: now, reads });
      return reads;
    } catch {
      return [];
    }
  };
}

/** For tests only. */
export function resetBinance(): void {
  pausedAt = null;
  kept.clear();
}

export const readBinance: OutsideReader = (question, now) => makeBinanceReader(fetch)(question, now);
export default readBinance;
